// Roland Jupiter-X / Xm (js/devices/defs/roland-jupiter-x.js over zencore-synth.js, which roland-juno-x.test.js covers too):
// what differs from the Juno-X. In the simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-jupiter-x.js';
import juno from '../js/devices/defs/roland-juno-x.js';
import { parseDt1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { SYN0_VIEWS } from '../js/devices/defs/zencore-synth-names.js';
import { identityTakes } from '../js/devices/identify.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const par = (o, key) => o._L?.byKey.get(key) ?? o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx()) => ({ ctx: c, toast() {}, g: { demo: true, client: {
  async send(b) { S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { for (const m of S.handle(Uint8Array.from(b))) collect({ raw: m }, Uint8Array.from(m)); if (complete && !complete()) throw new Error('No answer'); },
} } });
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const text = (o, d, key) => { const p = view(par(o, key), d); const v = readParam(d, p); return p.options ? p.options.find((x) => x[0] === v)?.[1] : formatParam(p, v); };
const change = (o, d, key, v) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, ctx()); };
const sent = (m) => { const p = parseDt1(m[0], T.MODEL); assert.equal(m.length, 1); assert.ok(p.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
const fresh = () => { T.target.part = 0; T.target.chosen = false; return def.simulate(); };
/** A tone of one of the analog models, as the simulator starts it. */
const analog = (m) => { const o = obj('analogtone'); const d = o.init(); for (const [k, v] of Object.entries(SYN0_VIEWS[m].init)) writeParam(d, { ...par(o, k), options: undefined, dynamic: undefined }, v); return d; };
const shown = (o, d) => o.params.filter((p) => !view(p, d).hidden).map((p) => view(p, d).label);

test('both models are recognised by their identity reply, and a Juno-X is not', () => {
  const reply = (family, rev) => Uint8Array.from([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, family, family === 0x65 ? 3 : 4, 0, 0, rev, 1, 0, 5, 0xf7]);
  const entry = { sysex: '41' };
  assert.match(def.describeIdentity(reply(0x65, 1)), /JUPITER-X,/);
  assert.match(def.describeIdentity(reply(0x65, 0)), /JUPITER-Xm,/);
  assert.equal(def.describeIdentity(reply(0x12, 0)), null);
  assert.deepEqual([[def, 0x65], [def, 0x12], [juno, 0x12], [juno, 0x65]].map(([d, f]) => identityTakes(entry, d, reply(f, 0))), [true, false, true, false]);
  const m = obj('scene').sendAll.build(obj('scene').init(), ctx())[0];
  assert.ok(def.recognise(m)); assert.equal(juno.recognise(m), false);
});

test('memory: 512 user scenes in two areas and 512 user tones', () => {
  assert.deepEqual([T.sceneAddr(0), T.sceneAddr(255), T.sceneAddr(256), T.sceneAddr(511), T.userToneAddr(511)].map(hex), ['40 00 00 00', '49 7b 00 00', '60 00 00 00', '69 7b 00 00', '57 7e 00 00']);
  assert.equal(T.requests.length, 2 + 512 + 512);
  assert.deepEqual(Array.from(parseDt1(obj('scene').slots.recall(1, 200, ctx()), T.MODEL).data), [85, 3, 72]);
  for (const g of T.GROUPS) if (g.kind !== 'user') assert.equal(g.names.length, g.count, g.name);
});

test('every setting of every page starts inside its range or list, for every model', () => {
  const pages = [...def.objects.map((o) => [o, o.init()]), ...[1, 2, 3, 4].map((m) => [obj('analogtone'), analog(m)])];
  for (const [o, d] of pages) {
    const keys = new Set();
    for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      assert.ok(!o.layout || o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${text(o, d, p0.key)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('JUPITER-X tone: addresses, and settings that depend on another', () => {
  T.target.part = 2;
  const o = obj('jupiterx'); const d = o.init();
  assert.deepEqual(sent(change(o, d, 'osc1_waveform', 5)), ['02 52 00 00', [5]]);
  assert.deepEqual(sent(change(o, d, 'filter_cutoff_freq', 1023)), ['02 52 01 42', [0, 3, 15, 15]]);
  assert.deepEqual(sent(change(o, d, 'lfo2_pan_depth', -63)), ['02 52 00 63', [1]]);
  assert.deepEqual(sent(change(o, d, 'condition', 100)), ['02 52 02 0c', [100]]);
  assert.equal(text(o, d, 'osc1_waveform'), 'SuperSAW');
  const has = (l) => shown(o, d).includes(l);
  assert.ok(!has('OSC1-2 XMOD')); change(o, d, 'osc12_mod_mode', 3); assert.ok(has('OSC1-2 XMOD'));
  assert.ok(has('LFO1 RATE') && !has('LFO1 RATE NOTE')); change(o, d, 'lfo1_sync_switch', 1); assert.ok(!has('LFO1 RATE') && has('LFO1 RATE NOTE'));
  T.target.part = 0;
});

test('analog models: each shows its own settings under its own names', () => {
  const o = obj('analogtone');
  const count = Object.fromEntries([1, 2, 3, 4].map((m) => [m, SYN0_VIEWS[m].rows.length]));
  for (const m of [1, 2, 3, 4]) {
    const d = analog(m); const l = shown(o, d);
    assert.equal(new Set(SYN0_VIEWS[m].rows.map((r) => r[0])).size, count[m], 'a setting twice');
    for (const [, label] of SYN0_VIEWS[m].rows) assert.ok(l.includes(label), `${SYN0_VIEWS[m].name}: ${label}`);
  }
  const d = analog(1);
  assert.deepEqual(['lfo_wave_form', 'osc1_feet', 'osc1_wave_form', 'mod_mode', 'filter_type', 'filter_slope'].map((k) => text(o, d, k)), ['SINE', "8'", 'SAW', 'OFF', 'JP', '-24dB']);
  assert.deepEqual(sent(change(o, d, 'mod_mode', 1)), ['02 10 00 3d', [1]]);
  assert.equal(text(o, d, 'mod_mode'), 'ON');
  assert.equal(text(o, analog(2), 'amp_env_select'), 'ENV2');
  assert.equal(text(o, analog(4), 'osc3_wave_form'), '1OCT DN');
  assert.ok(shown(o, analog(2)).includes('OSC2 MOD MODE') && !shown(o, analog(4)).includes('OSC2 MOD MODE'));
});

test('pages follow the parts; a preset of each bank opens under its name', async () => {
  const S = fresh(); const api = apiOn(S);
  assert.equal(obj('jupiterx').name(await obj('jupiterx').fetch(api)), T.GROUPS.find((g) => g.name === 'JUPITER-X').names[0]);
  T.target.part = 0; T.target.chosen = false;
  const o = obj('analogtone');
  for (const name of ['JUPITER-8', 'JX-8P', 'JUNO-106', 'SH-101']) {
    const b = T.GROUPS.findIndex((g) => g.name === name);
    const d = await o.slots.fetch(api, b, 3);
    assert.equal(o.name(d), T.GROUPS[b].names[3]); assert.equal(text(o, d, 'model'), name);
  }
  await assert.rejects(async () => { T.target.chosen = true; return obj('jupiterx').fetch(api); }, /on the Analog models page/);
});

test('arpeggio: the grid is shown as 2-64 steps, styles are the 128 of the list', () => {
  const o = obj('scene'); const d = o.init();
  assert.deepEqual(sent(change(o, d, 'arp1_end_of_grid', 63))[1].at(-1), 63);
  assert.equal(text(o, d, 'arp1_end_of_grid'), '64');
  assert.deepEqual(sent(change(o, d, 'arp1_arp_style', 127))[1], [7, 15]);
  assert.match(text(o, d, 'arp1_arp_style'), /^128 PLEXI 4/);
  assert.match(text(o, d, 'arp_keyboard_input_range_upper'), /^G9/);
});

test('files: what a page exports comes back the same', () => {
  for (const o of def.objects.filter((x) => x.fromSyx)) {
    const d = o.init(); o.setName?.(d, 'File Test');
    const m = o.toSyx(d, ctx());
    assert.deepEqual(o.fromSyx(m), d, o.key); assert.equal(m.length > 1 ? o.fromSyx(m.slice(1)) : null, null);
  }
});

test('translators: exact on the same block; a tone keeps its sound through the shared model', () => {
  const o = obj('analogtone'); const x = obj('jupiterx');
  for (const [p, d] of [[x, x.init()], ...[1, 2, 3, 4].map((m) => [o, analog(m)])]) assert.deepEqual(p.fromCommon(p.toCommon(d), p.init()).data, d);
  // a JUPITER-8 tone as a JUPITER-X tone and back
  const d = analog(1);
  for (const [k, v] of [['osc1_feet', 1], ['osc1_wave_form', 13], ['osc1_pulse_width', 40], ['osc2_wave_form', 12], ['osc2_coarse_tune', 7], ['osc2_fine_tune', 5], ['osc2_level', 128], ['filter_freq', 500], ['filter_env_depth', 300], ['env1_decay', 400], ['env2_release', 250], ['osc1_mod', 30], ['lfo_wave_form', 7], ['bender_pitch_depth', 700], ['filter_slope', 0]]) writeParam(d, { ...par(o, k), options: undefined, dynamic: undefined }, v);
  const c = o.toCommon(d); delete c.extra;
  const r = x.fromCommon(c, x.init());
  assert.deepEqual(['osc1_waveform', 'osc1_coarse_tune', 'osc2_waveform', 'osc2_coarse_tune', 'osc3_level', 'filter_slope', 'lfo1_wave_form', 'bender_pitch_depth_up'].map((k) => readParam(r.data, par(x, k))), [1, -12, 0, 7, 0, 0, 7, 7]);
  assert.ok(Math.abs(readParam(r.data, par(x, 'filter_cutoff_freq')) - 500) <= 1);
  assert.equal(r.report.dropped.length, 0, r.report.dropped.join());
  const c2 = x.toCommon(r.data); delete c2.extra;
  const back = o.fromCommon(c2, o.init()).data;
  const raw = (k) => readParam(back, { ...par(o, k), options: undefined, dynamic: undefined });
  assert.deepEqual(['osc1_feet', 'osc1_wave_form', 'osc1_pulse_width', 'osc2_coarse_tune', 'osc2_fine_tune', 'osc1_mod', 'bender_pitch_depth', 'env1_decay', 'env2_release'].map(raw), [1, 13, 40, 7, 5, 30, 700, 400, 250]);
});

test('translators: tones of a model the other unit does not have', () => {
  const j = obj('junotone', juno); const o = obj('analogtone');
  const d60 = j.init(); writeParam(d60, { ...j._L.p('model'), options: undefined, dynamic: undefined }, 5); writeParam(d60, j._L.p('filter_freq'), 321);
  const r = o.fromCommon(j.toCommon(d60), o.init());
  assert.equal(text(o, r.data, 'model'), 'JUNO-106'); assert.equal(readParam(r.data, par(o, 'filter_freq')), 321); assert.match(r.report.approximated.join(), /JUNO-60 → JUNO-106/);
  // a JUPITER-8 tone on a Juno-X becomes a JUNO tone, never a model it does not know
  const k = j.fromCommon(o.toCommon(analog(1)), j.init());
  assert.equal(readParam(k.data, { ...j._L.p('model'), options: undefined, dynamic: undefined }), 3);
  assert.equal(readParam(k.data, { ...j._L.p('osc2_level'), options: undefined, dynamic: undefined }), 255);
});

test('a port named after either model belongs to this editor, one named after a Jupiter-8 or Juno-X does not', async () => {
  const { DEVICES } = await import('../js/devices/registry.js');
  const list = DEVICES.filter((d) => /^roland-ju/.test(d.id)); const defs = new Map([['roland-jupiter-x', def], ['roland-juno-x', juno]]);
  const { byPortName } = await import('../js/devices/identify.js');
  assert.deepEqual(['JUPITER-X', 'JUPITER-Xm', '2- JUPITER-Xm MIDI 1', 'JUNO-X'].map((n) => byPortName(n, list, defs)[0]?.entry.id), ['roland-jupiter-x', 'roland-jupiter-x', 'roland-jupiter-x', 'roland-juno-x']);
  assert.ok(!byPortName('JUPITER-80', list, defs).some((c) => c.entry.id === 'roland-jupiter-x'));
});
