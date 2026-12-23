// The Alesis QS line (js/devices/defs/alesis-qs*.js): the packed bytes, the demo units, live changes, presets, the library
// and the translator. The checks against the units' own OS: alesis-qs-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fromBase64 } from '../js/core/mainlib/format.js';
import { pack, unpack, msg, getName } from '../js/devices/defs/alesis-qs-common.js';
import * as DATA from '../js/devices/defs/alesis-qs-data.js';
import qs6 from '../js/devices/defs/alesis-qs6.js';
import qs7 from '../js/devices/defs/alesis-qs7.js';
import qs8 from '../js/devices/defs/alesis-qs8.js';
import qs61 from '../js/devices/defs/alesis-qs6-1.js';
import qs62 from '../js/devices/defs/alesis-qs6-2.js';
import qsr from '../js/devices/defs/alesis-qsr.js';

const ALL = { qs6, qs7, qs8, qs61, qs62, qsr };
const obj = (def, key) => def.objects.find((o) => o.key === key);
const par = (def, o, key) => obj(def, o).params.find((p) => p.key === key);
const list = (o) => (!o ? [] : Array.isArray(o[0]) ? o : [o]);
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const demo = (def) => def._test.demo().programs.map((t) => fromBase64(t));

/** g and api with a demo unit behind them. */
function device(def) {
  def._test.unit.part = 0; def._test.last.at = -Infinity; def._test.last.mode = null;
  const sim = def.simulate(), sent = [];
  const run = (b) => { sent.push(Array.from(b)); return sim.handle(Uint8Array.from(b)) || []; };
  const g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); } };
  const ctx = { channel: 0, data: g.objectData, loaded: new Set(['program', 'mix', 'global']) };
  const api = { g, ctx, send: (o) => { for (const m of list(o)) run(m); }, request: async (b, match, decode) => { const r = run(b).find((x) => match(Uint8Array.from(x))); if (!r) throw new Error('no reply'); return decode(Uint8Array.from(r), ctx); }, setData() {} };
  const set = (o, key, v) => { const p = par(def, o, key), d = (g.objectData[o] ??= obj(def, o).init()); writeParam(d, p, v); const out = p.send(readParam(d, p), ctx, d); api.send(out); return list(out); };
  return { sim, sent, g, api, ctx, set };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('QS: seven bytes in eight, there and back', () => {
  for (const n of [350, 65, 138, 20, 7, 1]) { const d = Array.from({ length: n }, (_, i) => (i * 37 + 129) & 255); eq(unpack(pack(d)), d); assert.ok(pack(d).every((x) => x < 128)); }
  assert.deepEqual([350, 65, 138, 20].map((n) => msg.dump(0, 0, new Uint8Array(n)).length), [408, 83, 166, 31]);
  // a value from the unit: bit 0 of the first byte is bit 0 of the first packed one, bit 7 is bit 0 of the second
  eq(pack([0x81]), [0x01, 0x01]);
});

test('QS: every parameter reads back what is written and touches no other bit', () => {
  for (const def of [qs8, qs6, qsr]) for (const o of def.objects) {
    const keys = o.init(), drums = o.init();
    if (o.key === 'program') for (const s of [1, 4]) writeParam(drums, o.params.find((p) => p.key === `s${s}.type`), 1);
    for (const base of o.key === 'program' ? [keys, drums, ...[1, 2, 3, 4].map((c) => { const d = o.init(); writeParam(d, o.params.find((p) => p.key === 'fx.config'), c); return d; })] : [keys]) for (const p0 of o.params) {
      if (p0.relayout) continue; // a type, a group or the configuration changes other values with it
      if (/^s[23]\./.test(p0.key)) continue; // as sounds 1 and 4
      if (p0.dynamic?.(base, {}).hidden) continue;
      const d = Uint8Array.from(base), { min, max } = paramRange(p0), was = readParam(d, p0);
      for (const v of [min, max]) { writeParam(d, p0, v); assert.equal(readParam(d, p0), v, `${p0.key} ${v}`); }
      writeParam(d, p0, was); eq(d, base, p0.key);
    }
  }
  assert.equal(new Set(obj(qs8, 'program').params.map((p) => p.key)).size, obj(qs8, 'program').params.length);
});

test('QS: a live change reaches the edit buffer; the mode goes first', () => {
  for (const def of Object.values(ALL)) {
    const { sim, set, g } = device(def);
    g.objectData.program = obj(def, 'program').init(); sim.state.edit[0] = g.objectData.program.slice(0, 350); sim.state.fx[0] = g.objectData.program.slice(350);
    let out = set('program', 's1.vol', 55);
    eq(out[0], msg.mode(0)); eq(out[1], [0xf0, 0, 0, 14, 14, 0x10, 0x41, 0x00, 0x00, 55, 0xf7]);
    set('program', 's2.p.lfo', -40); set('program', 's4.tg.p10', 7);
    out = set('program', 's1.group', 9); assert.equal(out.length, 3, 'the group, then its sound');
    set('program', 's1.sound', 6);
    set('program', 's3.type', 1); set('program', 's3.d4.group', 3); set('program', 's3.d4.sound', 5); set('program', 's3.d4.tune', -13); set('program', 's3.d10.note', 61);
    set('program', 'c0.p1.speed', 33); set('program', 'c0.r1.bal', -20); set('program', 'c0.p3.speed', 12);
    eq(sim.state.edit[0], g.objectData.program.slice(0, 350), def.sysex.model); eq(sim.state.fx[0], g.objectData.program.slice(350));
    for (const c of [1, 2, 3, 4, 0]) { set('program', 'fx.config', c); eq(sim.state.fx[0], g.objectData.program.slice(350), `configuration ${c}`); }
    g.objectData.mix = Uint8Array.from(sim.state.mix);
    out = set('mix', 'ch5.program', 3 * 128 + 17); eq(out[0], msg.mode(1)); assert.equal(sim.state.mode, 1);
    set('mix', 'ch5.vol', 12); set('mix', 'ch16.oct', -2); set('mix', 'fxch', 4);
    eq(sim.state.mix, g.objectData.mix); assert.equal(getName(sim.state.edit[5], 8).trim(), def._test.PROGRAM_NAMES[2][17], 'the channel plays the program');
    g.objectData.global = Uint8Array.from(sim.state.global);
    for (const p of obj(def, 'global').params) if (!p.readOnly && p.key !== 'gm') { set('global', p.key, paramRange(p).max); eq(sim.state.global, g.objectData.global, p.key); set('global', p.key, paramRange(p).min); }
    eq(sim.state.global, g.objectData.global);
  }
});

test('QS: editing the program of a mix channel', async () => {
  const { sim, set, g, api, ctx } = device(qs8), o = obj(qs8, 'program');
  o.target.set('5');
  assert.equal(o.target.options(ctx).length, 17);
  g.objectData.program = await o.fetch(api);
  eq(g.objectData.program.slice(0, 350), sim.state.edit[5]);
  const before = Uint8Array.from(sim.state.edit[0]);
  const out = set('program', 's1.vol', 41);
  eq(out[0], msg.mode(1)); assert.equal(out[1][8] >> 3, 4, 'the channel');
  eq(sim.state.edit[5], g.objectData.program.slice(0, 350)); eq(sim.state.edit[0], before, 'program mode keeps its own');
  api.send(o.sendAll.build(g.objectData.program, ctx)); eq(sim.state.fx[1], g.objectData.program.slice(350));
  o.target.set('0');
});

test('QS: presets by name, reading them, storing and playing', async () => fast(async () => {
  assert.equal(qs8._test.PROGRAM_NAMES[0][0], 'TrueStereo'); assert.equal(qs8._test.MIX_NAMES[3][0], 'GM Multi'); assert.equal(qs6._test.PROGRAM_NAMES[0][0], 'GrandPiano');
  for (const def of Object.values(ALL)) for (const l of [...def._test.PROGRAM_NAMES.map((x) => [x, 128]), ...def._test.MIX_NAMES.map((x) => [x, 100])]) { assert.equal(l[0].length, l[1]); assert.ok(l[0].every((t) => t && t.length <= 10)); }
  for (const def of [qs8, qs6, qsr]) {
    const { sim, api, g, sent } = device(def), P = obj(def, 'program'), X = obj(def, 'mix');
    const d = await P.slots.fetch(api, 2, 31);
    assert.equal(P.name(d), def._test.PROGRAM_NAMES[1][31]); eq(sim.state.edit[0], d.slice(0, 350));
    api.send(P.slots.store(0, 77, {}, d)); eq(sim.state.programs[77], d.slice(0, 350)); eq(sim.state.effects[77], d.slice(350));
    assert.equal(await P.slots.fetchName(api, 0, 77), P.name(d));
    await P.slots.play(api, 0, 5); eq(sim.state.edit[0], sim.state.programs[5]); eq(g.objectData.program.slice(350), sim.state.effects[5]);
    const m = await X.slots.fetch(api, 1, 42);
    assert.equal(X.name(m), def._test.MIX_NAMES[0][42]); assert.equal(sim.state.global[13], 1, 'Program select is put back');
    api.send(X.slots.store(0, 99, {}, m)); eq(sim.state.mixes[99], m);
    await X.slots.play(api, 0, 99); eq(sim.state.mix, m);
    assert.ok(!sent.some((b) => b[5] === 0x12), 'no message for a card\'s memory');
    sim.state.global[13] = 0; // Program select OFF: the preset does not come
    await assert.rejects(P.slots.fetch(api, 3, 9), /Program Select/);
  }
}));

test('QS: the global settings: Connections never change, nothing is sent when they cannot be read', async () => {
  for (const def of Object.values(ALL)) {
    const { sim, api, sent } = device(def), o = obj(def, 'global'), d = o.init(), out = def === qsr ? 19 : 16;
    d[0] = 2; d[out] = 1; d[1] = 5;
    const a = o.actions.find((x) => /Send all/.test(x.label));
    await a.run({ ...api, data: d, setData() {} });
    assert.equal(sim.state.global[0], 0); assert.equal(sim.state.global[out], 0); assert.equal(sim.state.global[1], 5);
    sim.state.global[out] = 1; // THRU: the unit answers nothing
    const n = sent.length; await assert.rejects(a.run({ ...api, data: d, setData() {} })); assert.equal(sent.length, n + 1, 'only the request');
    for (const p of o.params) if (['io', 'midiout'].includes(p.key)) assert.ok(p.readOnly);
  }
  const clock = par(qs8, 'global', 'clock');
  assert.equal(clock.send(1, { loaded: new Set() }, obj(qs8, 'global').init()), null); assert.match(clock.after(null, 1, { loaded: new Set() }), /Not sent/);
  assert.ok(!par(qs6, 'global', 'clock') && !par(qs62, 'global', 'io') && !par(qsr, 'global', 'curve') && par(qsr, 'global', 'mixgroup'));
});

test('QS: the complete dump, the library and a dump sent back', () => {
  for (const def of [qs8, qs6]) {
    const { sim } = device(def), msgs = [];
    assert.equal(def.fullDump.length, 357);
    assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['User programs', 'User mixes', 'Global settings']);
    for (const s of def.fullDump) { const r = sim.handle(s.bytes()).filter((x) => s.accept(Uint8Array.from(x))); assert.equal(r.length, 1, s.label); msgs.push(Uint8Array.from(r[0])); }
    assert.equal(msgs.reduce((a, m) => a + m.length, 0), 79479, 'as the unit\'s own dump of everything');
    const items = def.libraryItems(msgs);
    assert.equal(items.length, 229); assert.equal(items.filter((x) => x.object === 'program' && x.msgs.length === 2).length, 128);
    eq(items[3].data.slice(350), sim.state.effects[3], 'program 3 with effect 3');
    assert.ok(msgs.every((m) => def.recognise(m) && def.describe(m)));
    const other = def.simulate(); other.state.programs[9].fill(0); for (const m of msgs) other.handle(m);
    eq(other.state.programs[9], sim.state.programs[9]);
    const syx = obj(def, 'program').toSyx(items[3].data), cut = [syx.slice(0, 408), syx.slice(408)].map((x) => Uint8Array.from(x));
    eq(obj(def, 'program').fromSyx(cut), items[3].data);
    const old = Uint8Array.from([0xf0, 0, 0, 14, 14, 4, 2, ...Array(141).fill(0), 0xf7]);
    assert.ok(def.recognise(old)); assert.equal(def.libraryItems([old])[0].object, null);
  }
});

test('QS: translation: exact within the line, by name between the QS6 and the others, and through the shared model', () => {
  const P8 = obj(qs8, 'program'), P6 = obj(qs6, 'program'), X8 = obj(qs8, 'mix'), init = P8.init();
  for (const d of demo(qs8)) { const c = JSON.parse(JSON.stringify(P8.toCommon(d))); eq(obj(qsr, 'program').fromCommon(c, init).data, d); const to6 = P6.fromCommon(c, P6.init()); assert.equal(P6.name(to6.data), P8.name(d)); }
  // the same sound keeps its name on the other list
  const d = demo(qs6)[0], there = P8.fromCommon(P6.toCommon(d), init).data, back = P6.fromCommon(P8.toCommon(there), P6.init()).data;
  assert.equal(back.length, d.length);
  const c = { model: 1, kind: 'patch', name: 'Fat One', osc: [{ wave: 'saw', coarse: -12, fine: 7 }, { wave: 'rom:Pure Sine', coarse: 0, fine: 0 }, { wave: 'supersaw' }], filter: { type: 'lpf', cutoff: 0.4, resonance: 0.6, envDepth: 0.5, env: { attack: 0.1, decay: 0.5, sustain: 0.3, release: 0.2 } }, amp: { level: 0.8, env: { attack: 0, decay: 0.4, sustain: 1, release: 0.3 } }, voice: { mode: 'mono', bendUp: 7, bendDown: -7 }, lfo: [{ wave: 'square', rate: 0.5, fade: 0.1 }] };
  const r = P8.fromCommon(c, init), t = P8.toCommon(r.data);
  assert.equal(P8.name(r.data), 'Fat One'); assert.deepEqual(t.osc.map((o) => o.wave), ['saw', 'sine', 'saw']); assert.equal(t.osc[0].coarse, -12); assert.equal(t.osc[0].fine, 7); assert.equal(t.voice.bendUp, 7);
  assert.ok(r.report.dropped.includes('filter resonance')); assert.ok(r.report.approximated.some((x) => /supersaw/.test(x))); assert.equal(t.lfo[0].wave, 'square');
  // a drum kit becomes drum sounds of ten
  const kit = { model: 1, kind: 'rhythm', name: 'Kit', notes: Array.from({ length: 43 }, (_, i) => ({ note: 36 + i, wave: `rom:${i % 2 ? 'Snare' : 'Kick'} ${i}`, level: 0.5, pan: 1 })) };
  const k = P8.fromCommon(kit, init), n = P8.toCommon(k.data);
  assert.equal(n.kind, 'rhythm'); assert.equal(n.notes.length, 40); assert.equal(n.notes[0].note, 36); assert.equal(n.notes[0].pan, 1); assert.ok(k.report.dropped.some((x) => /^3 drum/.test(x)));
  assert.equal(P8.category(k.data), 'drums');
  const m = fromBase64(qs8._test.demo().mixes[1]); eq(X8.fromCommon(X8.toCommon(m), X8.init()).data, m);
  const p = X8.toCommon(X8.fromCommon({ kind: 'performance', name: 'Two', parts: [{ channel: 3, level: 1, transpose: -13, low: 20, high: 60 }, { channel: 3, on: true }] }, X8.init()).data).parts.filter((x) => x.on);
  assert.equal(p.length, 2); assert.equal(p.find((x) => x.channel === 3).transpose, -13);
});

test('QS: only the chosen type\'s settings show, and every list holds its value', () => {
  const o = obj(qs8, 'program'), shown = (d, re) => o.params.filter((p) => re.test(p.key) && !p.dynamic?.(d, {}).hidden).map((p) => p.key);
  const d = o.init();
  assert.equal(shown(d, /^s1\.d\d/).length, 0); writeParam(d, par(qs8, 'program', 's1.type'), 1);
  assert.equal(shown(d, /^s1\./).length, 2 + 10 * 15);
  for (let c = 0; c < 5; c++) { writeParam(d, par(qs8, 'program', 'fx.config'), c); const l = shown(d, /^(c\d|fx)/); assert.ok(l.length > 30 && l.every((k) => k === 'fx.config' || k.startsWith(`c${c}.`))); }
  for (const x of [...demo(qs8), ...demo(qs6)]) assert.ok(readParam(x, par(qs8, 'program', 'fx.config')) < 5);
  assert.equal(DATA.FX_DEFAULTS.length, 5);
});

test('QS: a program that counts in another model\'s sound list is changed as the unit changes it', async () => {
  const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
  const q6 = await load('alesis-qs6'), q8 = await load('alesis-qs8'), P6 = q6.objects[0], P8 = q8.objects[0];
  const text = (o, d, key) => { const p = o.params.find((x) => x.key === key), v = { ...p, ...p.dynamic?.(d, { data: {} }) }; return v.options.find(([x]) => x === p.get(d))?.[1]; };
  const d = P6.init();
  assert.equal(d[9] >> 6, 1); assert.equal(P8.init()[9] >> 6, 2);
  P6.params.find((p) => p.key === 's1.group').set(d, 0); // the new sound of the first group is its GrandPiano
  const syx = P6.toSyx(d), at = syx.indexOf(0xf7) + 1, msgs = [syx.slice(0, at), syx.slice(at)].map((m) => Uint8Array.from(m));
  const back = P8.fromSyx(msgs);
  assert.equal(back[9] >> 6, 2);
  assert.match(text(P8, back, 's1.sound'), /BritePno1L/); // what the QS8's OS makes of it
  assert.deepEqual(P6.fromSyx(msgs), d);
});

test('QS: what the full plan found on the units: two effect levels of a drum, a preset name, the Keyboard switch', () => {
  const o = par(qs8, 'program', 's1.d1.fxlevel').options;
  assert.deepEqual([o[53][1], o[54][1], o[61][1], o[63][1]], ['83', '85', '96', '99']);
  assert.equal(DATA.PROGRAMS_QS6[1][39], 'Ethnoplukk');
  assert.equal(par(qs8, 'mix', 'ch1.group').label, 'Keyboard'); assert.equal(par(qsr, 'mix', 'ch1.group').label, 'Group');
});
