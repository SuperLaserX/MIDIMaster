// Moog Messenger: the words of a preset, the messages, controllers, slots with a copy before a store, files and translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, slotName } from '../js/devices/defs/moog-messenger.js';
import * as F from '../js/devices/defs/moog-messenger-data.js';
import { readParam, writeParam, formatParam, parseParam } from '../js/core/model/memmap.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

const [preset, settings] = def.objects, { M } = F, P = (k) => F.presetParams.find((p) => p.key === k), S = (k) => F.settingParams.find((p) => p.key === k);
const ctx = (link, more = {}) => ({ channel: 4, data: {}, loaded: new Set(), link: link && { key: link }, ...more });
const some = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.min + 1, Math.round((p.min + p.max) / 2), p.max - 1, p.max]);
/** Every setting on a value of its own. */
const mixed = (n, params, init) => { const d = init(); for (const p of params) p.set(d, p.options ? p.options[(n * 7 + p.number * 3) % p.options.length][0] : p.min + ((p.number * 2741 + 99 * n) % (p.max - p.min + 1))); return F.closed(d); };

test('Messenger: a preset has 732 settings, each with its own number and place', () => {
  assert.equal(F.presetParams.length, 732); assert.equal(F.settingParams.length, 29);
  for (const list of [F.presetParams, F.settingParams]) { assert.equal(new Set(list.map((p) => p.key)).size, list.length); assert.equal(new Set(list.map((p) => p.number)).size, list.length); }
  assert.equal(F.PSIZE, 636); assert.equal(F.GSIZE, 34);
  for (const p of F.presetParams) { assert.ok(preset.sections.some((s) => s.key === p.section), p.key); assert.ok(preset.layout.some((l) => l.group === p.group), p.group); if (p.options) assert.equal(new Set(p.options.map((o) => o[1])).size, p.options.length, p.label); }
});

test('Messenger: every value of each setting goes in and comes back, and changes nothing else', () => {
  for (const [params, init] of [[F.presetParams, F.initPreset], [F.settingParams, F.initSettings]]) for (const p of params) {
    const was = init();
    for (const v of some(p)) {
      const d = init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.label} ${v}`); assert.ok(formatParam(p, v).length, p.label);
      const off = [...d.keys()].filter((i) => d[i] !== was[i]); assert.ok(off.every((i) => i >= p.offset && i < p.offset + (p.kind === 'w' ? 1 : 2)), p.label);
    }
  }
});

test('Messenger: texts and typed values', () => {
  const both = (k, t, v, s = t) => { const x = parseParam(P(k), t, 0); assert.ok(Math.abs(x - v) <= 1, `${k} ${t}: ${x}`); assert.equal(formatParam(P(k), x), s); };
  both('f11', '50%', 4095); both('f13', '-25%', -2048); both('f3', '+7.00 semitones', 8191); both('f35', '120 BPM', 2730); both('f35', '300', 8191, '300 BPM'); both('f36', 'In 50%', -4096); both('qw3', 'C4', 60); both('qw3', '61', 61, 'C#4'); both('qw3', 'bb3', 58, 'A#3');
  assert.equal(formatParam(P('w16'), 15), '+24 semitones'); assert.equal(formatParam(P('w17'), 12), '-17 semitones'); assert.equal(F.noteOf('x'), null);
});

test('Messenger: the messages of a preset and of the settings', () => {
  const d = mixed(3, F.presetParams, F.initPreset), g = mixed(5, F.settingParams, F.initSettings);
  for (const m of [M.panel(d), M.preset(37, d)]) { assert.equal(m.length, 978); assert.deepEqual(F.decodePreset(m), d); assert.ok(m.slice(1, -1).every((x) => x < 128)); }
  assert.equal(M.settings(g).length, 75); assert.deepEqual(F.decodeSettings(M.settings(g)), g);
  for (const p of F.presetParams.filter((x) => x.kind === 'f')) assert.ok(Math.abs(p.get(d)) <= 8191);
  assert.deepEqual(M.panel(d).slice(0, 23), [0xf0, 4, 0x31, 4, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x60, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(M.askPanel(), [0xf0, 4, 0x31, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7]); assert.deepEqual(M.askPreset(255).slice(3, 7), [6, 1, 15, 15]); assert.deepEqual(M.askSettings().slice(3, 7), [6, 4, 0, 0]);
  assert.equal(F.numberOf(M.preset(200, d)), 200);
  for (const at of [40, 300, 900]) { const bad = M.panel(d); bad[at] ^= 1; assert.throws(() => F.decodePreset(bad), /damaged/); }
  assert.throws(() => F.decodePreset(M.panel(d).slice(0, 400)), /damaged/); assert.throws(() => F.decodeSettings([...M.settings(g).slice(0, 40), 0xf7]), /damaged/);
});

test('Messenger: "Send All Presets" becomes a message for each place, and the settings', () => {
  const g = mixed(2, F.settingParams, F.initSettings), list = F.range(256).map((n) => F.putName(F.initPreset(), `Sound ${n}`));
  const words = (d) => { const m = M.panel(d); return m.slice(16, -1); }, lead = (m) => m.slice(16, -1);
  const all = [0xf0, 4, 0x31, 3, 0, 7, 2, 62, 0, 17, 0, 0, 0, 0, 0x60, 0, ...lead(M.settings(g)), ...list.flatMap(words), 0xf7];
  assert.ok(def.recognise(all)); assert.match(def.skipOnSend(all), /replace/);
  const got = def.libraryItems([all]); assert.equal(got.length, 257); assert.equal(got[0].object, 'global'); assert.deepEqual(got[0].data, g);
  assert.deepEqual(got[256].data, list[255]); assert.equal(got[256].name, 'Sound 255'); assert.equal(got[256].label, 'Preset 16.16'); assert.deepEqual(got[17].msgs, [M.preset(16, list[16])]);
});

test('Messenger: items of a file are safe to send; harmful messages are left out', () => {
  const d = F.putName(F.initPreset(), 'Deep One'), kinds = (m) => def.libraryItems([m]).flatMap((x) => x.msgs.map((y) => y[3]));
  assert.deepEqual(kinds(I.reply(18, d)), [5]); assert.equal(F.numberOf(def.libraryItems([I.reply(18, d)])[0].msgs[0]), 18); assert.deepEqual(kinds(M.panel(d)), [4]); assert.deepEqual(kinds(M.settings(F.initSettings())), [7]); assert.equal(def.sendItems, true);
  for (const t of [2, 3, 0x13, 0x3b, 0x3f, 0x40, 0x41, 0x43, 0x7f]) assert.ok(def.skipOnSend([0xf0, 4, 0x31, t, ...new Array(12).fill(0), 0xf7]), `type ${t}`);
  for (const m of [M.panel(d), M.preset(1, d), M.settings(F.initSettings()), M.askPanel(), ...M.set(3, 1), [0xb0, 1, 2]]) assert.equal(def.skipOnSend(m), null);
  const sent = [M.askPanel(), M.askPreset(7), M.askSettings(), M.panel(d), M.preset(7, d), M.settings(F.initSettings()), ...M.set(1, 1)].map((m) => m[3]); assert.ok(sent.every((t) => [4, 5, 6, 7, 0x10, 0x11].includes(t)));
  assert.equal(def.recognise([0xf0, 4, 0x0c, 4, ...new Array(300).fill(0), 0xf7]), false); assert.equal(def.recognise(M.askPanel()), false); assert.ok(def.isRequest(M.askPanel()));
  assert.equal(def.describe(M.preset(16, d)), 'Messenger preset 2.1 Deep One'); assert.equal(def.describe(M.set(P('f11').number, 5)[1]), 'Messenger: Filter, Cutoff');
});

test('Messenger: controllers, 14 bits for the knobs', () => {
  assert.equal(F.BY_CC.size, F.presetParams.filter((p) => p.cc !== null).length);
  for (const p of F.BY_CC.values()) for (const v of some(p)) {
    const d = F.initPreset(); p.set(d, v); let got = F.initPreset(); const fine = {};
    for (const m of F.controlOf(p, d, 4)) { assert.equal(m[0], 0xb4); got = F.hearControl(got, fine, m[1], m[2]) ?? got; }
    assert.ok(Math.abs(p.get(got) - v) <= (p.kind !== 'f' ? 0 : p.cc > 31 ? 64 : 1), `${p.label} ${v}: ${p.get(got)}`);
  }
  assert.equal(F.hearControl(F.initPreset(), {}, 120, 0), null);
});

test('Messenger: over a cable a controller or the whole preset, over USB the value by itself', () => {
  const d = F.initPreset(), send = (p, c) => { const m = preset.sendParam(p, p.get(d), d, c); return Array.isArray(m[0]) ? m : [m]; };
  assert.deepEqual(send(P('f11'), ctx('din')).map((m) => m.slice(0, 2)), [[0xb4, 19], [0xb4, 51]]); assert.deepEqual(send(P('w22'), ctx('din')).map((m) => m[3]), [4]); assert.deepEqual(send(P('f11'), ctx('usb')).map((m) => m[3]), [0x10, 0x11]);
  for (const p of F.presetParams) { const one = F.oneOf(send(p, ctx('usb'))[1]); assert.deepEqual(F.putOne(d, one), d, p.label); }
  const g = F.initSettings(); S('w3').set(g, 9); S('w2').set(g, 2); const c = ctx('din', { data: { global: g }, loaded: new Set(['global']) });
  assert.equal(send(P('b1'), c)[0][0], 0xb9);
  assert.ok(preset.receive([0xb2, 78, 127], d, c)); assert.equal(preset.receive([0xb9, 78, 127], d, c), null);
});

test('Messenger: a change on the unit reaches the editor, the answer to a change of the editor does not go round', () => {
  const d = F.initPreset(), c = ctx('usb'), p = P('w18'), from = (v) => { const m = M.set(p.number, v)[1]; m[3] = 0x12; return m; };
  assert.equal(p.get(preset.receive(from(5), d, c)), 5);
  p.set(d, 3); preset.sendParam(p, 3, d, c); assert.equal(preset.receive(from(2), d, c), null);
  I.stateOf(c).sent.set(p.number, Date.now() - 5000); assert.equal(p.get(preset.receive(from(2), d, c)), 2);
  const g = M.set(S('w5').number, 2)[1]; g[3] = 0x12; assert.equal(preset.receive(g, d, c), null); assert.equal(S('w5').get(settings.receive(g, F.initSettings(), c)), 2);
});

test('Messenger: steps are drawn as a grid', () => {
  for (const [card, n, lanes] of [[F.CARDS.STEP, 64, 9], [F.CARDS.RHYTHM, 16, 1]]) { const f = findStepLanes(F.presetParams.filter((p) => p.group === card), card, true); assert.equal(f.lanes.length, lanes, f.lanes.map((l) => l.rest).join()); assert.equal(f.length, n); }
  const d = F.initPreset(); P('qw0').set(d, 12); assert.equal(preset.groupInfo[F.CARDS.STEP].steps.end(d), 12);
});

test('Messenger: slots and the demo unit', () => {
  const unit = def.simulate(), one = (m) => unit.handle(m), all = (l) => l.flatMap((m) => one(m));
  assert.equal(slotName(0), '1.1'); assert.equal(slotName(255), '16.16'); assert.deepEqual(preset.slots.recall(12, 3, ctx()), [[0xb4, 0, 0], [0xb4, 32, 1], [0xc4, 67]]);
  const [m] = one(M.askPreset(195)); assert.ok(def.fullDump[195].accept(m)); assert.ok(!def.fullDump[194].accept(m)); assert.equal(def.fullDump.length, 257);
  const d = F.putName(mixed(4, F.presetParams, F.initPreset), 'Mine'); one(M.preset(195, d)); assert.deepEqual(F.decodePreset(one(M.askPreset(195))[0]), d);
  all(preset.slots.recall(12, 3, { channel: 0 })); assert.deepEqual(F.decodePreset(one(M.askPanel())[0]), d);
  assert.ok(def.identity(one([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0])); assert.equal(def.describeIdentity(one([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]), 'Messenger, system 1.1.0');
  const [echo] = one(M.set(P('f11').number, 100)[1]); assert.equal(echo[3], 0x12); assert.equal(P('f11').get(F.decodePreset(one(M.askPanel())[0])), 100);
});

test('Messenger: opening a preset plays it, also with program changes off', async () => {
  const unit = def.simulate(), sent = [], c = ctx('usb'), api = { ctx: c, send: (l) => sent.push(...l), request: async (m, ok, dec) => dec(unit.handle(m).find(ok)) };
  await preset.slots.fetch(api, 2, 5); assert.equal(sent.at(-1)[0], 0xc4); assert.equal(sent.at(-1)[1], 37);
  const g = F.initSettings(); S('b6').set(g, 0); c.data.global = g; c.loaded.add('global'); sent.length = 0;
  const d = await preset.slots.fetch(api, 2, 5); assert.deepEqual(sent, [M.panel(d)]);
});

test('Messenger: a store keeps a copy first and can be put back', async () => {
  const unit = def.simulate(), lib = [], sent = [], d = F.initPreset();
  const api = { ctx: ctx('usb'), request: async (m, ok, dec) => dec(unit.handle(m).find(ok)), confirm: async () => true, toast() {}, g: { entry: { id: 'moog-messenger' }, host: { library: { put: async (x) => lib.push(x) } }, emit() {}, client: { send: async (m) => sent.push(m) } } };
  const was = F.decodePreset(unit.handle(M.askPreset(20))[0]);
  assert.equal(await def.beforeWrite(api, [M.panel(d)]), true); assert.equal(lib.length, 0);
  assert.equal(await def.beforeWrite(api, [M.preset(20, d)]), true); assert.equal(lib.length, 1); assert.deepEqual([...lib[0].bytes], M.preset(20, was)); assert.match(lib[0].name, /preset 2\.5/);
  const back = preset.actions.find((a) => a.label === 'Put back'); assert.ok(back.available()); await back.run(api); assert.deepEqual(sent, [M.preset(20, was)]); assert.ok(!back.available());
  assert.equal(await def.beforeWrite({ ...api, request: async () => { throw new Error('No answer.'); }, confirm: async () => false }, [M.preset(3, d)]), false);
});

test('Messenger: names, Init and the translator', () => {
  const d = mixed(9, F.presetParams, F.initPreset), n = F.putName(d, 'Größe 1 abcdefghijk'); assert.equal(F.presetName(n), 'Gre 1 abcdef'); assert.equal(F.presetName(F.putName(n, '')), '');
  assert.deepEqual(preset.fromCommon(preset.toCommon(d), F.initPreset()).data, d);
  const c = preset.toCommon(F.putName(d, 'Copy')); delete c.extra;
  const { data } = preset.fromCommon(c, F.initPreset()), c2 = preset.toCommon(data);
  assert.equal(c2.name, 'Copy'); assert.equal(c2.filter.type, c.filter.type); assert.equal(c2.filter.slope, c.filter.slope); assert.ok(Math.abs(c2.filter.cutoff - c.filter.cutoff) < 0.001);
  for (const k of ['attack', 'decay', 'sustain', 'release']) assert.ok(Math.abs(c2.amp.env[k] - c.amp.env[k]) < 0.001);
  const own = { name: 'X', osc: [{ wave: 'saw', coarse: 0, level: 1 }, { wave: 'pulse', pulseWidth: 0.2, coarse: 7, fine: 10, level: 0.5 }, { wave: 'square', coarse: -12, level: 0.7 }, { wave: 'noise', level: 0.3 }], filter: { type: 'hpf', slope: 24, cutoff: 0.4 }, pitch: { lfo2: 0.2, envDepth: 0.3 }, lfo: [{ wave: 'saw', rate: 0.5 }, { wave: 'triangle', rate: 0.6 }], voice: { bendUp: 13, octave: 1 } };
  const o = preset.toCommon(preset.fromCommon(own, F.initPreset()).data);
  assert.deepEqual(o.osc.map((x) => x.wave), ['saw', 'pulse', 'square', 'noise']); assert.ok(Math.abs(o.osc[1].coarse + o.osc[1].fine / 100 - 7.1) < 0.02); assert.ok(Math.abs(o.osc[1].pulseWidth - 0.2) < 0.01);
  assert.equal(o.filter.type, 'hpf'); assert.equal(o.lfo[0].wave, 'saw'); assert.ok(Math.abs(o.pitch.lfo2 - 0.2) < 0.001); assert.ok(Math.abs(o.pitch.envDepth - 0.3) < 0.001); assert.equal(o.voice.octave, 1); assert.equal(o.voice.bendUp, 12);
});
