// The Roland INTEGRA-7 editor (roland-integra7.js, roland-sn-blocks.js) with its simulator: connecting, the part a tone page edits,
// instruments, effects, names, files, translators, and the things the unit must never get.
// What the unit's own OS does with the messages: tests/roland-integra7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import * as FW from '../js/devices/defs/roland-integra7-fw.js';
import { SRX_WAVES } from '../js/devices/defs/roland-srx-waves.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-integra7.js';
import jdxa from '../js/devices/defs/roland-jdxa.js';
import { step as nextSeed } from './helpers/random.js';

const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const ALL = def.objects.map((o) => o.key);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const addrOf = (m) => addrToInt(Array.from(m.slice(7, 11)));
const DT = (a, data) => Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a), data));
const split = (bytes) => { const out = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); out.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; } return out; };

/** The simulator behind the calls an object's fetch and the slots make. */
function unit() {
  T.reset();
  const sim = def.simulate();
  const sent = [], toasts = [];
  const c = ctx();
  const client = { request: async (bytes, { collect }) => { sent.push(Array.from(bytes)); for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) collect({ raw: Uint8Array.from(m) }); } };
  const g = { client, demo: true, connected: true, host: { device: { update: (v) => Object.assign(c.settings, v) } }, setSlotName: (k, b, i, n) => { (c.names[k] ??= new Map()).set(`${b}:${i}`, n); } };
  const api = { g, ctx: c, toast: (t) => toasts.push(t), send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } };
  return { sim, sent, api, ctx: c, toasts };
}
let seed = 11;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
/** Every parameter somewhere in its range; effect and instrument parameters in the range of their type. */
function fill(o) {
  const d = o.init();
  for (const p of o.params.filter((x) => x.fx || (x.picker && !x.bank))) { const opts = p.options ?? p.dynamic(d, ctx()).options; writeParam(d, { ...p, dynamic: undefined, options: undefined }, opts[rnd(opts.length)][0]); p.after?.(d, readParam(d, p), ctx()); }
  for (const p of o.params) {
    if (p.fx || p.picker || p.program || p.hidden || p.readOnly) continue;
    const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p;
    if (q.hidden || q.readOnly) continue;
    writeParam(d, { ...q, dynamic: undefined, options: undefined }, q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
    p.after?.(d, readParam(d, p), ctx());
  }
  return d;
}

test('connecting reads the studio set, the loaded expansions and the names of the presets', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  T.reset();
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-integra7', model: 'INTEGRA-7', sysex: '41' }, def);
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['studio']);
  assert.deepEqual(host.device.value.integra7Slots, [5]);
  // all names, without a page opened: 64 studio sets, 512 + 1109, 256 + 256, 64 + 26, 256 + 896 + the 312 tones and 34 kits of the SRX05
  assert.deepEqual(Object.fromEntries(['studio', ...T.KINDS].map((k) => [k, g.ctx.names[k].size])), { studio: 64, acoustic: 512, synth: 1621, drums: 90, pcm: 1464, pcmkit: 80 });
  assert.equal(T.unread(g.ctx).length, 0);
  const tone = par(obj('studio'), 'p0', 'Tone Number').dynamic(g.ctx.data.studio, g.ctx).options;
  assert.deepEqual([tone.length, tone[0], tone[127][1]], [128, [0, '001 Acoustic 001'], '128 Acoustic 128']);
  g.destroy();
});

test('the blocks are the sizes the OS answers with, and every byte has a parameter or a kept first value', () => {
  const sizes = { studio: 84 + 84 + 99 + 16 + 7 + 16 * (1 + 77 + 8), acoustic: 70 + 145, synth: 64 + 145 + 61 * 3 + 37, drums: 20 + 145 + 84 + 62 * 19, pcm: 80 + 145 + 41 + 154 * 4 + 60, pcmkit: 18 + 145 + 84 + 88 * 195 + 50, system: 56 + 47 };
  assert.deepEqual([sizes.studio, sizes.pcm, sizes.pcmkit], [1666, 942, 17457]);
  let params = 0;
  for (const key of ALL) {
    const o = obj(key), built = T.BUILT[key];
    assert.equal(o.size, sizes[key], key);
    const owner = new Array(o.size).fill(0);
    for (const [at, n] of built.fixed) for (let i = 0; i < n; i++) owner[at + i]++;
    const width = (p) => (!p.picker ? p.nibbles || 1 : /Wave Group/.test(p.label) ? 5 : 2);
    for (const p of o.params) for (let i = 0; i < width(p); i++) owner[p.offset + i]++;
    assert.equal(owner.filter((x) => x === 0).length, 0, `${key}: bytes without a parameter`);
    assert.equal(owner.filter((x) => x > 2).length, 0, `${key}: bytes with more than one parameter`);
    params += o.params.length;
  }
  assert.deepEqual(['studio', ...T.KINDS].map((k) => T.BUILT[k].parts.length), [53, 2, 6, 65, 8, 92]);
  assert.equal(params, 1385 + 112 + 252 + 958 + 714 + 13523 + 29);
});

test('every parameter starts in its range and in its list, with a text for every value', () => {
  for (const key of ALL) {
    const o = obj(key), d = o.init(), c = ctx();
    const seen = new Set(), names = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${key} ${p0.key} twice`); seen.add(p0.key);
      const p = p0.dynamic ? { ...p0, ...p0.dynamic(d, c) } : p0;
      if (p.hidden) continue;
      const v = readParam(d, p);
      assert.ok(p.label && !/dummy|reserve/i.test(p.label), `${key} ${p.key} label ${p.label}`);
      if (p.options) assert.ok(p.options.some(([x]) => x === v), `${key} ${p.key} ${p.label}: ${v} is not in its list`);
      else { assert.ok(v >= p.min && v <= p.max, `${key} ${p.key} ${p.label}: ${v} outside ${p.min}..${p.max}`); if (p.format) for (const x of [p.min, v, p.max]) assert.equal(typeof p.format(x), 'string', `${key} ${p.label}`); }
      if (/Source$|Channel$|Output Assign$|Category$|Wave (Left|Right)|Instrument$/.test(p.label)) assert.ok(p.options, `${key} ${p.label} is a list`);
      const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!names.has(k), `${key}: ${k} twice`); names.add(k); // no two controls of a card with one name
    }
  }
  const st = obj('studio'), pcm = obj('pcm'), sy = obj('synth');
  const pt = (l) => par(st, 'p0', l);
  assert.deepEqual([pt('Receive Channel').options[15], pt('Pitch Bend Range').format(25), pt('Portamento Time').format(128), par(obj('system'), 'system', 'Studio Set Control Channel').options.slice(-2)], [[15, '16'], 'TONE', 'TONE', [[15, '16'], [16, 'OFF']]]);
  assert.deepEqual(par(sy, 't0', 'Mode').options.map(([, s]) => s), ['BYPASS', 'LPF1', 'HPF', 'BPF', 'PKG', 'LPF2', 'LPF3', 'LPF4']);
  // the unit's screen: keyfollow in tens, curve 0 has a name, phrases have names
  assert.deepEqual([par(pcm, 't0', 'Cutoff Keyfollow', 'Filter')?.format(-20), pcm.params.find((p) => p.plain === 'Bias Level').format(3), pcm.params.find((p) => p.plain === 'TVF Cutoff Velocity Curve').options[0][1], pcm.params.find((p) => p.plain === 'Phrase Number').options[1][1]], ['-200', '+30', 'FIXED', '001 Piano 01']);
  assert.deepEqual([127, 128, 134, 149].map((v) => par(pcm, 't0', 'Rate', 'LFO 1').format(v)), ['127', '64thTri', '16th', 'Double']);
  assert.deepEqual([par(pcm, 'common', 'Category').options.length, par(pcm, 'common', 'Category').options[1][1]], [36, 'Ac.Piano']);
  // the steps of the step LFO are a step grid
  const steps = pcm.params.filter((p) => p.section === 't0' && p.group === 'LFO step');
  const lanes = findStepLanes(steps, 'LFO step', true);
  assert.deepEqual([lanes.lanes.length, lanes.length, pcm.groupInfo['LFO step'].steps.lanes[lanes.lanes[0].rest]], [1, 16, 'Level']);
  // envelopes are drawn
  for (const [k, s] of [['pcm', 't0'], ['pcmkit', 'k36'], ['synth', 't0']]) for (const card of ['Filter', 'Amplifier']) assert.ok(obj(k).groupInfo[card].envelope(obj(k).params.filter((p) => p.section === s && p.group === card)), `${k} ${card}`);
});

test('waves: the lists follow the wave group, internal or an SRX expansion', () => {
  assert.deepEqual([FW.WAVES.pcm.length, FW.WAVES.synth.length, Object.keys(SRX_WAVES).length], [1083, 450, 12]);
  for (const [i, x] of FW.EXPANSIONS.slice(0, 12).entries()) assert.equal(SRX_WAVES[i + 1].length, x[2], x[0]);
  for (const [k, s, g] of [['pcm', 't1', 'Wave'], ['pcmkit', 'k40', 'Wave 3']]) {
    const o = obj(k), d = o.init(), group = par(o, s, 'Wave Group', g), left = par(o, s, 'Wave Left / Mono', g), right = par(o, s, 'Wave Right', g);
    assert.equal(group.dynamic(d).options.length, 13);
    assert.equal(left.dynamic(d).options.length, 1084);
    writeParam(d, group, 16384 + 5);
    assert.deepEqual(Array.from(d.slice(group.offset, group.offset + 5)), [1, 0, 0, 0, 5]);
    assert.equal(left.dynamic(d).options.length, 819); assert.equal(right.dynamic(d).options[1][1], `001 ${SRX_WAVES[5][0]}`);
    const m = group.send(0, ctx(), d);
    assert.deepEqual([addrOf(m) - T.toneAt(k, 0), m.length - 13], [group.address - T.toneAt(k, 0), 5]);
  }
});

test('an instrument shows its own settings and brings its first values', () => {
  const o = obj('acoustic'), d = o.init(), c = ctx(), inst = par(o, 'common', 'Instrument');
  const shown = () => o.params.filter((p) => /^Modify/.test(p.plain)).map((p) => ({ ...p, ...p.dynamic(d) })).filter((p) => !p.hidden);
  assert.deepEqual(shown().map((p) => p.label), ['String Resonance', 'Key Off Resonance', 'Hammer Noise', 'Stereo Width', 'Nuance', 'Tone Character']);
  const by = (name) => { const x = FW.INSTRUMENTS.find((r) => r[2] === name); return x[0] * 128 + x[1]; };
  writeParam(d, inst, by('TW Organ')); inst.after(d, by('TW Organ'));
  assert.equal(shown().length, 22);
  writeParam(d, inst, by('Oboe')); const m = inst.send(by('Oboe'), c, d);
  assert.deepEqual([addrOf(m), m.length - 13], [A('19 02 00 20'), 34]);
  assert.deepEqual(shown().map((p) => [p.label, p.options?.length ?? 0]), [['Noise Level', 0], ['Growl Sens', 0], ['Play Scale', 6], ['Scale Key', 12], ['Glide', 2], ['Variation', 2]]);
  assert.deepEqual(shown().map((p) => readParam(d, p)), [64, 0, 0, 0, 0, 0]);
  const conc = by('Concert Mono'); writeParam(d, inst, conc); inst.after(d, conc);
  assert.ok(!shown().some((p) => p.label === 'Nuance'));
  // instruments of an expansion that is not loaded are not offered once the unit has said what is loaded
  const n = (s) => inst.dynamic(d, { settings: s }).options.length;
  assert.deepEqual([n({}), n({ integra7Slots: [5] }), n({ integra7Slots: [15] })], [127, FW.INSTRUMENTS.filter((x) => !x[4]).length, FW.INSTRUMENTS.filter((x) => !x[4] || x[4] === 3).length]);
  // every instrument: each setting with a list or a range that its first value is in
  for (const x of FW.INSTRUMENTS) { const v = x[0] * 128 + x[1]; writeParam(d, inst, v); inst.after(d, v); for (const p of shown()) { const now = readParam(d, p); assert.ok(p.label && (p.options ? p.options.some(([y]) => y === now) : now >= p.min && now <= p.max), `${x[2]} ${p.label} ${now}`); } }
});

test('effects: a new type sends its first values, the hidden ones too', () => {
  assert.deepEqual(Object.entries(FW.FX).map(([k, l]) => `${k} ${l.length}`), ['mfx 68', 'chorus 4', 'reverb 7']);
  const st = obj('studio'), d = st.init(), c = ctx();
  const rv = par(st, 'fx', 'Reverb Type');
  writeParam(d, rv, 6); rv.after(d, 6);
  const msgs = rv.send(6, c, d);
  assert.deepEqual(msgs.map((m) => [addrOf(m), m.length - 13]), [[A('18 00 06 00'), 1], [A('18 00 06 03'), 96]]);
  const value = (k) => { const x = Array.from(msgs[1].slice(11 + 4 * k, 15 + 4 * k)); return (x[0] << 12 | x[1] << 8 | x[2] << 4 | x[3]) - 32768; };
  assert.deepEqual([0, 1, 2, 3].map(value), [4, 64, 0, 64]);
  for (const [k, s, base] of [['acoustic', 'mfx', '19 02 02 00'], ['synth', 'mfx', '19 01 02 00'], ['drums', 'mfx', '19 03 02 00'], ['pcm', 'mfx', '19 00 02 00'], ['pcmkit', 'mfx', '19 10 02 00']]) {
    const o = obj(k), x = o.init(), t = par(o, s, 'MFX Type');
    assert.deepEqual(t.send(5, c, x).map((m) => [addrOf(m), m.length - 13]), [[A(base), 1], [A(base) + 17, 128]], k);
  }
});

test('the drum kit is a table: a row for each note, a column for each setting', () => {
  const o = obj('drums'), d = o.init(), [map] = o.kit.maps(d);
  assert.deepEqual([map.kit.notes.length, map.kit.notes[0].note, map.kit.notes.at(-1).note, o.kit.columns.length], [62, 27, 88, 13]);
  for (const { note } of map.kit.notes) for (const col of o.kit.columns) assert.ok(o.params.includes(o.kit.param('kit', col.key, note)), `${note} ${col.key}`);
  assert.equal(o.kit.param('kit', 'Level', 26), null);
  const inst = o.kit.param('kit', 'Inst Number', 38), snare = FW.DRUMS.findIndex((x) => /Snare/.test(x)) + 1;
  writeParam(d, inst, snare);
  assert.match(o.kit.maps(d)[0].kit.notes.find((x) => x.note === 38).label, /Snare/);
  assert.deepEqual([addrOf(inst.send(snare, ctx(), d)), inst.options.length], [A('19 03 1B 00'), 295]);
});

test('the page takes the first part that plays its kind of tone; a part chosen on the page stays', async () => {
  const { sim, api, ctx: c } = unit();
  for (const [kind, n] of [['acoustic', 0], ['synth', 1], ['pcm', 2], ['drums', 9], ['pcmkit', 10]]) {
    const d = await obj(kind).fetch(api);
    assert.deepEqual([d.length, T.target[kind].part, sim.kind(n)], [obj(kind).size, n, kind]);
    assert.equal(obj(kind).target.value(), String(n));
    assert.match(obj(kind).target.options()[n][1], new RegExp(`^Part ${n + 1} \\(`));
  }
  const pcm = obj('pcm');
  pcm.target.set('0');
  await assert.rejects(pcm.fetch(api), /Part 1 plays an SN acoustic tone\. Choose another part/);
  // the unit has nothing to edit in a GM2 tone
  api.send(DT(T.partAt(4) + 6, [121, 0, 0])); pcm.target.set('4');
  await assert.rejects(pcm.fetch(api), /Part 5 plays a GM2 sound, which cannot be edited/);
  // none at all
  const { api: a2, sim: s2 } = unit();
  for (const n of [10]) a2.send(DT(T.partAt(n) + 6, [89, 64, 3]));
  assert.equal(s2.kind(10), 'acoustic');
  await assert.rejects(obj('pcmkit').fetch(a2), /No part of the studio set plays a PCM drum kit/);
  // a sound of another kind sent to a part: first the kind's first preset, then the blocks
  T.reset(); T.target.pcmkit.part = 3;
  const d = fill(obj('pcmkit')), msgs = obj('pcmkit').sendAll.build(d, c);
  assert.deepEqual([msgs.length, addrOf(msgs[0]), Array.from(msgs[0].slice(11, 14))], [93, T.partAt(3) + 6, [86, 64, 0]]);
  a2.send(msgs);
  assert.deepEqual(Array.from(await obj('pcmkit').fetch(a2)), Array.from(d));
  assert.equal(T.target.pcmkit.part, 3);
  assert.equal(obj('pcmkit').sendAll.build(d, c).length, 92, 'the part is known to play one now');
  T.reset();
});

test('choosing a tone for a part: banks and numbers of its kind, the page of the tone reads again', async () => {
  const { api, ctx: c, sim } = unit();
  const st = obj('studio'), d = await st.fetch(api);
  c.data.studio = d; c.loaded.add('studio'); c.loaded.add('acoustic');
  const [bank, pc] = [par(st, 'p0', 'Tone Bank'), par(st, 'p0', 'Tone Number')];
  assert.deepEqual(bank.dynamic(d, c).options.length, 2 + 2 + 4 + 9 + 1 + 1 + 2 + 7 + 10 + 1 + 1 + 1, 'no expansion before the unit has said what is loaded');
  await T.readExpansions(api);
  assert.deepEqual(c.settings.integra7Slots, [5]);
  assert.deepEqual(bank.dynamic(d, c).options.filter(([, s]) => /SRX/.test(s)).map(([v, s]) => [v >> 7, v & 127, s]), [[93, 4, 'PCM tone SRX05 1-128'], [93, 5, 'PCM tone SRX05 129-256'], [93, 6, 'PCM tone SRX05 257-312'], [92, 4, 'PCM drum kit SRX05']]);
  writeParam(d, pc, 100); writeParam(d, bank, 86 * 128 + 64); // a bank of 14 kits: number 101 is not there
  bank.after(d, 0, c);
  assert.deepEqual(Array.from(d.slice(pc.offset - 2, pc.offset + 1)), [86, 64, 0]);
  assert.ok(!c.loaded.has('acoustic'));
  api.send(bank.send(0, c, d));
  assert.equal(sim.kind(0), 'pcmkit');
  writeParam(d, bank, 120 * 128); assert.deepEqual(pc.dynamic(d, c).options.map(([v, s]) => `${v} ${s}`).slice(0, 3), ['0 001 GM2 STANDARD', '8 009 GM2 ROOM', '16 017 GM2 POWER']);
  writeParam(d, bank, 121 * 128 + 9); assert.equal(pc.dynamic(d, c).options.length, 1);
  assert.equal(readParam(d, pc), pc.dynamic(d, c).options[0][0]);
});

test('the memory lists: select, edit, names, what plays only', async () => {
  const { api, ctx: c, sim, toasts } = unit();
  await T.readExpansions(api);
  for (const kind of ['studio', ...T.KINDS]) {
    const s = obj(kind).slots, c2 = c;
    if (kind !== 'studio') await obj(kind).fetch(api);
    for (const [bank] of s.banks(c2)) {
      const b = T.BANKS[kind][bank], n = b.count, names = [];
      await s.scanBank(api, bank, (i, name) => { names[i] = name; });
      if (b.fixed && !b.known) continue;
      assert.equal(names.filter(Boolean).length, n, `${kind} ${b.label}`);
      assert.equal(s.writable(bank), b.user !== undefined);
      if (b.fixed) { await assert.rejects(s.fetch(api, bank, 0), /play only/); continue; }
      const d = await s.fetch(api, bank, n - 1);
      assert.equal(obj(kind).name(d).trimEnd(), names[n - 1].slice(0, kind === 'studio' || kind === 'acoustic' || kind === 'drums' ? 16 : 12), `${kind} ${b.label}`);
      if (kind === 'studio') { T.reset(); api.send(s.recall(0, 0, c)); } // back to the set that plays every kind
    }
  }
  assert.equal(obj('synth').slots.slotLabel(1, 4), '133');
  assert.equal(sim.userWrites(), 0); assert.equal(sim.saves(), 0); assert.deepEqual(toasts, []);
  await obj('pcm').slots.play(api, T.BANKS.pcm.findIndex((b) => b.label.startsWith('SRX01')), 0);
  assert.match(toasts[0], /SRX01.* is not loaded/);
  T.reset();
});

test('whole sends: what plays now only, no studio set selection, everything comes back', async () => {
  let sent = [];
  for (const key of ALL) {
    const { sim, api, sent: out } = unit(); // a filled studio set gives its parts other tones: each object with the demo unit as it starts
    const o = obj(key), d = fill(o);
    assert.equal(o.sendAll.memory, false, key);
    if (T.KINDS.includes(key)) await o.fetch(api);
    const msgs = o.sendAll.build(d, ctx());
    for (const m of msgs) {
      const a = addrOf(m);
      assert.equal(def.skipOnSend(m), null, key); assert.ok(T.place(a) && !T.place(a).user);
      assert.ok(a >= T.HELD.at + T.HELD.n, `${key}: the bytes that load a studio set`);
    }
    const before = key === 'system' ? await o.fetch(api) : null;
    api.send(msgs);
    const back = await o.fetch(api);
    if (before) for (let i = 0; i < T.HELD.n; i++) d[i] = before[i];
    assert.deepEqual(Array.from(back), Array.from(d), key);
    for (const p of o.params.filter((x) => !x.hidden).slice(0, 400)) if (!p.picker && !p.program && p.plain !== 'Side 1 Sound Mode') api.send(p.send(readParam(d, p), api.ctx, d));
    assert.equal(sim.userWrites(), 0); assert.equal(sim.saves(), 0);
    sent = sent.concat(out);
  }
  assert.ok(sent.length > 1500);
  for (const m of sent) assert.equal(def.skipOnSend(m), null);
  // after the messages that load something, time
  assert.deepEqual([DT(T.partAt(3) + 6, [89, 64, 0]), DT(T.partAt(3), new Array(77).fill(0)), DT(T.partAt(3) + 9, [1]), DT(T.SETUP + 4, [85, 0, 1]), DT(T.SETUP, [1]), DT(T.toneAt('pcm', 0), [65])].map((m) => def.gapAfter(m)), [200, 200, 0, 500, 500, 0]);
  T.reset();
});

test('files: sounds back from their messages, stored sounds named, dangerous messages left out on the way to the unit', () => {
  for (const key of ALL) {
    const o = obj(key), d = fill(o), msgs = split(o.toSyx(d, ctx()));
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
  }
  const { sim, api } = unit();
  const run = (re) => def.fullDump.filter((s) => re.test(s.label)).flatMap((s) => sim.handle(Uint8Array.from(s.bytes(api.ctx)))).map((m) => Uint8Array.from(m));
  const dump = run(/^Stored .* (064|012)$/), items = def.libraryItems(dump);
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.name.trim()}|${i.msgs.length}`), ['Studio set|studio|INIT STUDIO|53', 'SN acoustic tone|acoustic|INIT TONE|2', 'SN synth tone|synth|INIT TONE|6', 'SN drum kit|drums|INIT KIT|65', 'PCM synth tone|pcm|INIT TONE|8', 'PCM drum kit|pcmkit|INIT KIT|92']
    .flatMap((x) => (/PCM drum/.test(x) ? ['012'] : ['012', '064']).map((n) => `Stored ${x.replace('|', ` ${n}|`)}`)));
  for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size, i.label);
  for (const m of dump) assert.equal(def.skipOnSend(m), null); // they go through the store, which asks first (the -store test)
  assert.equal(def.tidySend(dump.map((m) => Array.from(m))).length, dump.length);
  // the dump: what plays now, then the 1184 stored sounds bank by bank
  assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['What plays now', 'Stored Studio sets 1-64', 'Stored SN acoustic tones 1-128', 'Stored SN acoustic tones 129-256', 'Stored SN synth tones 1-128', 'Stored SN synth tones 129-256', 'Stored SN synth tones 257-384',
    'Stored SN synth tones 385-512', 'Stored SN drum kits 1-64', 'Stored PCM synth tones 1-128', 'Stored PCM synth tones 129-256', 'Stored PCM drum kits 1-32']);
  assert.equal(def.fullDump.length, 19 + 1184);
  // what plays now goes back in the same order: the studio set brings the kinds of tone, the tones follow
  const now = def.requests.flatMap((s) => sim.handle(Uint8Array.from(s.bytes(api.ctx)))).map((m) => Array.from(m));
  assert.equal(now.length, 2 + 53 + 12 * 2 + 6 + 8 + 65 + 92);
  const safe = def.tidySend(now);
  assert.deepEqual([safe.length, addrOf(safe[0]), safe[0].length - 13], [now.length, T.SETUP + 7, 49]);
  for (const [a, re] of [['0F 00 10 10', /user memory/], ['0F 00 04 02', /does not write/], ['10 00 00 00', /does not write/], ['20 00 00 00', /does not write/], ['19 04 00 00', /does not write/], ['19 13 00 00', /does not write/], ['6E 40 00 00', /does not write/]]) assert.match(def.skipOnSend(DT(A(a), [1])), re, a);
  for (const a of ['10 00 00 00', '20 00 00 00', '0F 00 10 10', '44 00 00 00']) assert.match(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(A(a)), 64)), /outside/, a);
  for (const a of ['0F 00 03 02', '0F 00 04 02', '0F 00 00 10', '6E 3F 00 00']) assert.equal(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(A(a)), 64)), null, a);
  assert.match(def.describe(Uint8Array.from(now.find((m) => m.length - 13 === 50))), /^INTEGRA-7 DT1 [0-9A-F ]{11} \(50 bytes\): Part 11: PCM drum kit$/);
});

test('names: 16 characters for a studio set, an SN acoustic tone and an SN drum kit, 12 for the others and for a key', () => {
  for (const [key, n] of [['studio', 16], ['acoustic', 16], ['drums', 16], ['synth', 12], ['pcm', 12], ['pcmkit', 12]]) {
    const o = obj(key), d = o.init(), f = [].concat(o.nameField)[0];
    f.set(d, 'A long name that goes on');
    assert.equal(o.name(d).trimEnd(), 'A long name that goes on'.slice(0, n).trimEnd()); assert.equal(f.length, n);
    const sent = f.send(d, ctx(), o.init());
    assert.ok(sent.length >= 8 && sent.every((m) => T.place(addrOf(m)).object === key), key);
  }
  const kit = obj('pcmkit'), d = kit.init(), f = kit.nameField.find((x) => x.section === 'k36');
  f.set(d, 'Kick'); assert.equal(f.get(d).trimEnd(), 'Kick');
  assert.ok(f.send(d, ctx(), kit.init()).every((m) => addrOf(m) >= A('19 10 2E 00') && addrOf(m) < A('19 10 2E 0C')));
});

test('a key or velocity limit moved past the other one takes it along, as in the OS', () => {
  const { sim } = unit();
  for (const [k, s, g, l, n] of [['pcm', 'pmt', 'Partial 2', 'Keyboard Range', 2], ['pcmkit', 'k40', 'Wave 3', 'Velocity Range', 10]]) {
    T.target[k].part = n;
    const o = obj(k), d = o.init(), [lo, hi] = ['Lower', 'Upper'].map((x) => par(o, s, `${l} ${x}`, g)), at = T.toneAt(k, n) + lo.address - T.BUILT[k].parts[0].address;
    const both = () => [readParam(d, lo), readParam(d, hi)], unitHas = () => Array.from(sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(at), 2)))[0].slice(11, 13));
    for (const [p, v, want] of [[lo, 40, [40, 127]], [hi, 80, [40, 80]], [lo, 100, [100, 100]], [hi, 10, [10, 10]]]) { writeParam(d, p, v); sim.handle(Uint8Array.from(p.send(v, ctx(), d))); assert.deepEqual([both(), unitHas()], [want, want]); }
    sim.handle(DT(at, [90, 20])); assert.deepEqual(unitHas(), [90, 90]);
  }
  T.reset();
});

test('the simulator: values taken whole, scale tune, sound mode', () => {
  const { sim } = unit();
  const get = (a, n) => sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(a), n))).flatMap((m) => Array.from(m.slice(11, -2)));
  const drum = T.toneAt('drums', 9) + A('00 00 10 00');
  sim.handle(DT(drum, [1, 2])); assert.deepEqual(get(drum, 4), [0, 0, 0, 1]);
  sim.handle(DT(drum, [0, 0, 1, 2])); assert.deepEqual(get(drum, 4), [0, 0, 1, 2]);
  assert.deepEqual(get(drum, 2), []);
  const p = T.partAt(0);
  sim.handle(DT(p + 0x2b, [2, 1])); assert.deepEqual(get(p + 0x2d, 12).map((v) => v - 64), T.scaleNotes(2, 1));
  sim.handle(DT(p + 0x30, [70])); assert.deepEqual(get(p + 0x2b, 1), [0], 'a note sets the type to CUSTOM');
  sim.handle(DT(T.toneAt('acoustic', 0) + 16, [5])); sim.handle(DT(T.SETUP, [1])); assert.deepEqual(get(T.toneAt('acoustic', 0) + 16, 1), [5]);
  sim.handle(DT(T.SETUP, [2])); assert.deepEqual(get(T.toneAt('acoustic', 0) + 16, 1), [127]);
  sim.handle(DT(A('0F 00 10 10'), [1])); assert.equal(sim.saves(), 1);
  sim.handle(DT(T.userAt('pcm', 3), [65])); assert.equal(sim.userWrites(), 1);
});

test('what the unit sets by itself, the editor sets too: the notes of a scale tune type', () => {
  const st = obj('studio'), d = st.init(), c = ctx(), p9 = (l) => par(st, 'p9', l, 'Scale tune'), [type, key] = [p9('Type'), p9('Key')];
  const notes = () => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((l) => readParam(d, p9(l)));
  writeParam(d, type, 2); writeParam(d, key, 1); key.after(d, 1, c);
  assert.deepEqual(notes(), [16, 28, -2, 32, 43, 14, 26, -4, 30, 0, 12, 45]); // the OS's (docs/devices/roland-integra7.md)
  assert.equal(p9('C').dynamic(d, c).readOnly, true);
  writeParam(d, type, 0); type.after(d, 0, c);
  assert.deepEqual([p9('C').dynamic(d, c), notes()[0]], [{}, 16]);
});

test('translators: exact within the INTEGRA-7, the main settings for other instruments', () => {
  for (const key of ['studio', ...T.KINDS]) {
    const o = obj(key), d = fill(o), c = o.toCommon(d);
    assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d), key);
    const r = o.fromCommon({ ...c, extra: {} }, o.init());
    assert.equal(r.data.length, o.size); assert.ok(r.report.mapped.length, key);
  }
  const pcm = obj('pcm'), d = pcm.init();
  writeParam(d, par(pcm, 't0', 'Cutoff Frequency'), 64); writeParam(d, par(pcm, 't1', 'Coarse Tune'), 12); writeParam(d, par(pcm, 'pmt', 'Switch', 'Partial 2'), 1);
  const saw = FW.WAVES.pcm.indexOf('JP-8 Saw A') + 1; writeParam(d, par(pcm, 't0', 'Wave Left / Mono'), saw);
  const c = pcm.toCommon(d);
  assert.deepEqual([c.osc.length, c.osc[1].coarse, c.osc[1].wave, c.filter.type], [2, 12, 'rom:StGrand pA L', 'lpf']);
  const back = pcm.fromCommon({ ...c, extra: {} }, pcm.init()).data;
  for (const [s, l] of [['t0', 'Cutoff Frequency'], ['t1', 'Coarse Tune'], ['t0', 'Wave Left / Mono'], ['t1', 'Wave Left / Mono']]) assert.equal(readParam(back, par(pcm, s, l)), readParam(d, par(pcm, s, l)), l);
  // a PCM tone as an SN synth tone and back: the filter follows
  const sn = obj('synth').fromCommon({ ...c, extra: {} }, obj('synth').init());
  assert.equal(readParam(sn.data, par(obj('synth'), 't0', 'Cutoff')), 64);
  // an SN synth tone and a JD-XA digital synth tone are the same bytes, both ways
  const xa = jdxa.objects.find((o) => o.key === 'digital'), s = fill(obj('synth'));
  const there = xa.fromCommon(obj('synth').toCommon(s), xa.init()).data;
  assert.deepEqual(Array.from(there), Array.from(s));
  assert.deepEqual(Array.from(obj('synth').fromCommon(xa.toCommon(there), obj('synth').init()).data), Array.from(s));
  // instruments and drums by name
  const ac = obj('acoustic'), oboe = ac.fromCommon({ kind: 'patch', name: 'X', osc: [{ wave: 'rom:Oboe' }] }, ac.init());
  assert.equal(FW.INSTRUMENTS.find((x) => x[0] === oboe.data[T.INST_AT] && x[1] === oboe.data[T.INST_AT + 1])[2], 'Oboe');
  const kit = obj('drums').fromCommon({ kind: 'rhythm', notes: [{ note: 38, wave: 'rom:Rock Kick', level: 0.5 }, { note: 20, wave: 'rom:x' }] }, obj('drums').init());
  assert.equal(readParam(kit.data, obj('drums').kit.param('kit', 'Inst Number', 38)), 4);
  assert.match(kit.report.dropped[0], /note 20/);
  const pc = obj('studio').toCommon(obj('studio').init());
  assert.deepEqual([pc.kind, pc.parts.length, pc.parts[15].channel], ['performance', 16, 15]);
});

test('voice reserves: 0 to 63 and FULL, at the addresses of the MIDI Implementation', async () => {
  const { default: unit } = await import('../js/devices/defs/roland-integra7.js');
  for (const [key, group, at] of [["studio", 16, [50331672, 50331673, 50331674, 50331675, 50331676, 50331677, 50331678, 50331679, 50331680, 50331681, 50331682, 50331683, 50331684, 50331685, 50331686, 50331687]]]) {
    const list = unit.objects.find((o) => o.key === key).params.filter((p) => p.group === 'Voice reserve');
    assert.deepEqual(list.map((p) => p.address), at);
    const p = list[0], d = unit.objects.find((o) => o.key === key).init();
    d[p.offset] = 64;
    assert.equal(p.read(d), 64);
    assert.equal(list.length, group);
    assert.deepEqual([p.min, p.max, p.format ? p.format(64) : p.options.find(([v]) => v === 64)[1]], [0, 64, 'FULL']);
  }
});
