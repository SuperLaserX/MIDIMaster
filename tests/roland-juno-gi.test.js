// The Roland JUNO-Gi editor (roland-juno-gi.js, roland-sn-blocks.js) with its simulator: connecting, the layer and the part a page edits, tones
// and their Modify Parameters, effects, names, files, translators, and the things the unit must never get.
// What the unit's own OS does with the messages: tests/roland-juno-gi-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import * as FW from '../js/devices/defs/roland-juno-gi-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-juno-gi.js';
import integra from '../js/devices/defs/roland-integra7.js';
import { step } from './helpers/random.js';

const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const ALL = def.objects.map((o) => o.key);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const addrOf = (m) => addrToInt(Array.from(m.slice(7, 11)));
const DT = (a, data) => Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a), data));
const RQ = (a, size) => Uint8Array.from(rq1(MODEL, 0x10, intToAddr(a), size));
const split = (bytes) => { const out = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); out.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; } return out; };
const bare = (p) => ({ ...p, dynamic: undefined, options: undefined });

/** The simulator behind the calls an object's fetch and the slots make. */
function unit() {
  T.reset();
  const sim = def.simulate(), sent = [], toasts = [], c = ctx();
  const client = { request: async (bytes, { collect }) => { sent.push(Array.from(bytes)); let n = 0; for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) { collect({ raw: Uint8Array.from(m) }); n++; } if (!n) throw new Error('no answer'); } };
  const g = { client, demo: true, connected: true };
  const api = { g, ctx: c, toast: (t) => toasts.push(t), send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } };
  return { sim, sent, api, ctx: c, toasts };
}
let seed = 11;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
/** Every parameter somewhere in its range; effect and Modify Parameters in the range of their type. */
function fill(o) {
  const d = o.init(), now = (p) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
  const put = (p, q) => { writeParam(d, { ...q, dynamic: undefined, options: undefined }, q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1)); p.after?.(d, readParam(d, p), ctx()); };
  for (const p of o.params.filter((x) => x.fx || x.picker || x.bank || x.program)) put(p, now(p));
  for (const p of o.params) { const q = now(p); if (!p.fx && !p.picker && !p.bank && !p.program && !q.hidden && !q.readOnly) put(p, q); }
  return d;
}

test('connecting reads the live set and the names of the user memories', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  T.reset();
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const real = tr._reply; tr._reply = (b) => real.call(tr, b, 0); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-juno-gi', model: 'JUNO-Gi', sysex: '41' }, def);
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['live']);
  assert.deepEqual(['live', 'studio'].map((k) => g.ctx.names[k].size), [256, 8]);
  assert.equal(obj('live').name(g.ctx.data.live).trimEnd(), 'Demo Live Set');
  g.destroy();
});

test('the blocks are the sizes the OS answers with, and every byte has a parameter or a kept first value', () => {
  const fx = 2 * 145 + 84 + 83;
  const sizes = { live: 65 + fx + 4 * (66 + 75 + 37) + 35, studio: 77 + fx + 16 * (1 + 68 + 75 + 37), tone: 80 + 41 + 4 * 154 + 60 + 37, kit: 18 + 88 * 195 + 50 + 37, system: 57 + 46 + 9 + 86 + 78 + 25 + 22 };
  assert.deepEqual(ALL, Object.keys(sizes));
  for (const key of ALL) {
    const o = obj(key), built = T.BUILT[key], owner = new Array(o.size).fill(0);
    assert.equal(o.size, sizes[key], key);
    for (const [at, n] of built.fixed) for (let i = 0; i < n; i++) owner[at + i]++;
    for (const p of o.params) for (let i = 0; i < (p.label === 'Wave Group' ? 5 : p.bank ? 2 : p.nibbles || 1); i++) owner[p.offset + i]++;
    assert.deepEqual(owner.flatMap((x, i) => (x ? [] : [i])), [], `${key}: bytes without a parameter`);
    assert.equal(owner.filter((x) => x > 2).length, 0, `${key}: bytes with more than one parameter`);
  }
});

test('every parameter starts in its range and in its list, with a text for every value', () => {
  for (const key of ALL) {
    const o = obj(key), d = o.init(), c = ctx(), seen = new Set(), names = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${key} ${p0.key} twice`); seen.add(p0.key);
      const p = p0.dynamic ? { ...p0, ...p0.dynamic(d, c) } : p0;
      if (p.hidden) continue;
      const v = readParam(d, p);
      assert.ok(p.label && !/dummy|reserve/i.test(p.label), `${key} ${p.key} label ${p.label}`);
      if (p.options) assert.ok(p.options.some(([x]) => x === v), `${key} ${p.key} ${p.label}: ${v} is not in its list`);
      else { assert.ok(v >= p.min && v <= p.max, `${key} ${p.key} ${p.label}: ${v} outside ${p.min}..${p.max}`); if (p.format) for (const x of [p.min, v, p.max]) assert.equal(typeof p.format(x), 'string', `${key} ${p.label}`); }
      if (/Source$|Control Channel$|Output Assign$|Destination \d$|^Tone$|Live Set$|Bank$|Curve/.test(p.label)) assert.ok(p.options, `${key} ${p.label} is a list`);
      const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!names.has(k), `${key}: ${k} twice`); names.add(k);
    }
  }
  // the unit's own words
  const live = obj('live'), tone = obj('tone'), sys = obj('system'), words = (p) => p.options.map(([, s]) => s);
  assert.deepEqual([par(live, 'l0', 'Pitch Bend Range').format(25), par(live, 'l0', 'Portamento Time').format(128), par(live, 'l0', 'Bias Level').format(11), par(live, 'l0', 'Bias Level').format(10)], ['TONE', 'TONE', 'TONE', '+10']);
  assert.deepEqual(words(par(live, 'l0', 'Velocity Curve Type')), ['OFF', '1', '2', '3', '4']);
  assert.deepEqual([par(live, 'play', 'Keyboard Velocity').format(0), par(live, 'play', 'Split Range').format(0), par(live, 'play', 'Split Range').format(60)], ['REAL', 'OFF', 'C4']);
  assert.deepEqual(words(par(live, 'common', 'Type', 'Preview')), ['SINGLE', 'RHYTHM', 'MULTI']);
  assert.deepEqual(words(par(live, 'play', 'Chord Key')).slice(0, 6), ['G', 'G#', 'A', 'Bb', 'B', 'C']);
  for (const [o, s, l] of [[live, 'common', 'Tone Control 1 Source'], [tone, 'common', 'Source']]) assert.ok(words(o.params.find((p) => p.section === s && p.label === l)).includes('CC01 MODULATION'), l);
  assert.ok(sys.params.some((p) => p.options?.some(([, s]) => s === 'TYPE1')));
  for (const card of ['Filter', 'Amplifier', 'Pitch']) assert.ok(tone.groupInfo[card].envelope(tone.params.filter((p) => p.section === 't0' && p.group === card)), card);
});

test('waves: two groups, listed with a sound of the unit that plays each', () => {
  const o = obj('tone'), d = o.init(), [g, l] = ['Wave Group', 'Wave Left / Mono'].map((x) => par(o, 't0', x)), names = (v) => { writeParam(d, bare(g), v); return l.dynamic(d).options; };
  assert.deepEqual(g.dynamic(d).options, [[16384 + 55, 'Internal A'], [16384 + 56, 'Internal B']]);
  const [a, b] = g.dynamic(d).options.map(([v]) => names(v));
  assert.ok(a.length > 400 && b.length > 40);
  assert.deepEqual([a[0], /^001 in \S/.test(a[1][1])], [[0, 'OFF'], true]);
  writeParam(d, bare(g), 16384 + 3); writeParam(d, bare(l), 9);
  assert.deepEqual(l.dynamic(d).options, [[9, '009']], 'a group that this unit does not have keeps its number');
  assert.ok(g.dynamic(d).options.some(([, s]) => s === 'Group 1 / 3'), JSON.stringify(g.dynamic(d).options));
});

test('a tone brings the first values of its Modify Parameters and keeps the offsets', () => {
  const o = obj('live'), d = o.init(), c = ctx(), [bank, tone] = [par(o, 'l1', 'Tone Bank'), par(o, 'l1', 'Tone')], cut = par(o, 'l1', 'Cutoff Offset', 'Offsets');
  const shown = () => o.params.filter((p) => p.section === 'l1' && p.group === 'Modify').map((p) => ({ ...p, ...p.dynamic?.(d) })).filter((p) => !p.hidden);
  writeParam(d, cut, 12);
  for (const b of bank.options ?? bank.dynamic(d, c).options) {
    writeParam(d, bare(bank), b[0]); bank.after(d, b[0], c);
    const l = tone.dynamic(d, c).options, kind = T.kindOf(T.playing[1]);
    assert.ok(l.length > 0 && l.some(([v]) => v === readParam(d, tone)), b[1]);
    writeParam(d, bare(tone), l.at(-1)[0]); tone.after(d, 0, c);
    assert.equal(d[T.HOLD[1].modify.offset], kind === 'kit' ? 2 : 1, b[1]);
    for (const p of shown()) { const v = readParam(d, p); assert.ok(p.label && (p.options ? p.options.some(([y]) => y === v) : v >= p.min && v <= p.max), `${b[1]} ${p.label} ${v}`); }
  }
  assert.equal(readParam(d, cut), 12, 'the offsets stay');
  const m = list(tone.send(0, c, d))[0];
  assert.deepEqual([addrOf(m), m.length - 13], [T.layerAt(1) + 6, 3]);
  T.reset();
});

test('effects: a new type sends its first values', () => {
  const c = ctx();
  for (const [k, s, l] of [['live', 'x0', 'MFX Type'], ['live', 'x1', 'MFX Type'], ['live', 'fx', 'Chorus Type'], ['studio', 'fx', 'Reverb Type'], ['system', 'input', 'Input Effect Type']]) {
    const o = obj(k), d = o.init(), t = par(o, s, l), v = t.options[2][0];
    writeParam(d, t, v); t.after?.(d, v, c);
    const msgs = list(t.send(v, c, d));
    assert.ok(msgs.length >= 2 && msgs.slice(1).every((m) => addrOf(m) > addrOf(msgs[0])), `${k} ${s} ${msgs.length}`);
  }
});

test('the tone page takes the first layer or part that plays a tone; one chosen on the page stays', async () => {
  const { sim, api } = unit(), tone = obj('tone'), kit = obj('kit');
  await tone.fetch(api); await kit.fetch(api);
  assert.deepEqual([T.target.tone.n, T.target.kit.n], [0, 1], 'the demo live set has a rhythm set on layer 2');
  assert.match(tone.target.options()[1][1], /^Layer 2 \(UPPER2\) - rhythm set$/);
  tone.target.set('1');
  await assert.rejects(tone.fetch(api), /Layer 2 \(UPPER2\) does not play a tone/);
  kit.target.set('13');
  assert.equal(kit.name(await kit.fetch(api)).trimEnd(), FW.NAMES['86.0'][0].trimEnd());
  // a tone sent to a layer that plays a rhythm set: first a tone, then the blocks
  const d = fill(tone), msgs = tone.sendAll.build(d, api.ctx);
  assert.deepEqual([addrOf(msgs[0]), Array.from(msgs[0].slice(11, 14)), sim.kind(1)], [T.layerAt(1) + 6, [87, 0, 0], 'kit']);
  api.send(msgs);
  assert.equal(sim.kind(1), 'tone');
  assert.deepEqual(Array.from(await tone.fetch(api)), Array.from(d));
  assert.equal(tone.sendAll.build(d, api.ctx).length, msgs.length - 1);
  T.reset();
});

test('the memory lists: play, edit, names; nothing is stored by them', async () => {
  const { api, sim, toasts } = unit();
  for (const kind of ['live', 'studio', 'tone', 'kit']) {
    T.reset();
    const s = obj(kind).slots;
    for (const [bank] of s.banks()) {
      const n = s.count(bank), names = [];
      await s.scanBank(api, bank, (i, name) => { names[i] = name; });
      assert.equal(names.filter((x) => x !== undefined).length, n, `${kind} ${bank}`);
      const d = await s.fetch(api, bank, n - 1);
      assert.equal(obj(kind).name(d).trimEnd(), names[n - 1].trimEnd(), `${kind} ${bank}`);
      assert.equal(s.writable(bank), kind === 'live' && bank < 2);
    }
  }
  assert.deepEqual([sim.userWrites(), toasts.length], [0, 0]);
  // a studio set needs its control channel, and the editor says so
  sim.handle(DT(T.SYSTEM + 0x13, [16]));
  await obj('studio').slots.play(api, 0, 2);
  assert.match(toasts[0], /Studio Set Control Channel .* is OFF/);
  sim.handle(DT(T.SYSTEM + 0x13, [4])); await obj('studio').slots.play(api, 0, 2);
  assert.equal(toasts.length, 1);
  assert.equal(sim.mode(), 1);
  T.reset();
});

test('whole sends: what plays now only, no selection, everything comes back', async () => {
  for (const key of ALL) {
    const { sim, api, sent } = unit(), o = obj(key), d = fill(o);
    assert.equal(o.sendAll.memory, false, key);
    if (T.KINDS.includes(key)) await o.fetch(api);
    const msgs = o.sendAll.build(d, api.ctx);
    for (const m of msgs) { assert.equal(def.skipOnSend(m), null, key); assert.ok(addrOf(m) >= T.HELD.at + T.HELD.n, `${key}: the bytes that load a set`); }
    const before = key === 'system' ? await o.fetch(api) : null;
    api.send(msgs);
    const back = await o.fetch(api);
    if (before) for (let i = 0; i < T.HELD.n; i++) d[i] = before[i];
    assert.deepEqual(Array.from(back), Array.from(d), key);
    if (key !== 'kit') for (const p of o.params) if (!p.picker && !p.program && !p.bank && !p.dynamic?.(d, api.ctx)?.readOnly) api.send(p.send(readParam(d, p), api.ctx, d));
    assert.equal(sim.userWrites(), 0);
    for (const m of sent) if (m[0] === 0xf0) assert.equal(def.skipOnSend(m), null);
  }
  assert.deepEqual([DT(T.SETUP + 1, [84, 0, 1]), DT(T.SETUP, [1]), DT(T.layerAt(3) + 6, [87, 0, 0]), DT(T.partAt(15), new Array(68).fill(0)), DT(T.layerAt(1) + 9, [1]), Uint8Array.of(0xcf, 3)].map((m) => def.gapAfter(m)), [500, 500, 200, 200, 0, 500]);
  T.reset();
});

test('files: sounds back from their messages, stored sets named, messages the unit must not get left out', () => {
  for (const key of ALL) {
    const o = obj(key), d = fill(o), msgs = split(o.toSyx(d, ctx()));
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
  }
  const { sim, api } = unit();
  const run = (steps) => steps.flatMap((s) => { const got = sim.handle(Uint8Array.from(s.bytes(api.ctx))); if (s.expect) assert.equal(got.length, s.expect, s.label); else assert.ok(got.length, s.label); return got; }).map((m) => Uint8Array.from(m));
  const dump = run(def.fullDump.filter((s) => /^User live set 001$|^Stored studio set 1$/.test(s.label))), items = def.libraryItems(dump);
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.name.trim()}|${i.msgs.length}`), ['User live set 001|live|Demo Live Set|18', 'Stored studio set 001|studio|Demo Studio Set|69']);
  for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size, i.label);
  for (const m of dump) assert.equal(/stored studio set/.test(def.skipOnSend(m) ?? ''), addrOf(m) >= T.userAt('studio', 0));
  assert.match(def.skipOnSend(DT(T.userAt('live', 0) + 4 * 128 - 20, [1])), /does not know/);
  // the dump: what plays now, then the stored sets bank by bank, one request each
  assert.deepEqual([def.fullDump.length, new Set(def.fullDump.map((s) => s.entry)).size], [7 + 2 + 20 + 256 + 8, 4]);
  const now = run(def.requests).map((m) => Array.from(m)), safe = def.tidySend(now);
  assert.deepEqual([safe.length, ...safe.slice(0, 2).flatMap((m) => [addrOf(m) - T.SETUP, m.length - 13])], [now.length + 1, 7, 5, 48, 9], 'not the bytes that load a set, not sides 2-4');
  assert.match(def.skipOnSend(DT(T.SETUP + 13, [84, 0, 1])), /does not write/);
  for (const a of ['02 00 7F 00', '0F 00 10 10', '14 00 00 00', '70 00 00 00', '7F 00 00 00']) { assert.match(def.skipOnSend(DT(A(a), [1])), /does not write/, a); assert.match(def.skipOnSend(RQ(A(a), 64)), /outside/, a); }
  assert.match(def.describe(Uint8Array.from(now.at(-1))), /^JUNO-Gi DT1 [0-9A-F ]{11} \(\d+ bytes\): Part 16: PCM tone$/);
});

test('names: 16 characters for a set, 12 for a tone, a rhythm set and its keys', () => {
  for (const [key, n] of [['live', 16], ['studio', 16], ['tone', 12], ['kit', 12]]) {
    const o = obj(key), d = o.init(), f = [].concat(o.nameField)[0];
    f.set(d, 'A long name that goes on');
    assert.equal(o.name(d).trimEnd(), 'A long name that goes on'.slice(0, n).trimEnd()); assert.equal(f.length, n);
    assert.ok(f.send(d, ctx(), o.init()).every((m) => T.place(addrOf(m)).object === key), key);
  }
  assert.equal(obj('kit').nameField.length, 89);
});

test('what the unit sets by itself, the editor and the simulator set too: scale tunes and ranges', () => {
  const { sim } = unit(), get = (a, n) => sim.handle(RQ(a, n)).flatMap((m) => Array.from(m.slice(11, -2)));
  const at = T.partAt(4) + 0x2b;
  sim.handle(DT(at, [2, 1])); assert.deepEqual(get(at + 2, 12).map((v) => v - 64), T.scaleNotes(2, 1));
  sim.handle(DT(at + 3, [70])); assert.deepEqual(get(at, 1), [2], 'a note leaves the type');
  const o = obj('studio'), d = o.init(), p = (l) => par(o, 'p4', l, 'Scale tune');
  writeParam(d, p('Type'), 2); writeParam(d, p('Key'), 1); p('Key').after(d, 1, ctx());
  assert.deepEqual(Array.from(d.slice(p('C').offset, p('C').offset + 12)).map((v) => v - 64), T.scaleNotes(2, 1));
  assert.equal(p('C').dynamic(d).readOnly, true);
  // with Tempo Override ON the tempo of the live set is the system tempo
  const lv = obj('live'), sy = obj('system'), [c, sd, tempo] = [ctx(), sy.init(), par(sy, 'system', 'System Tempo')];
  c.data.system = sd; c.loaded.add('system');
  for (const [on, want] of [[0, 120], [1, 90]]) { writeParam(sd, par(sy, 'system', 'Tempo Override'), on); par(lv, 'common', 'Tempo').after(Uint8Array.from(lv.init(), (v, i) => (i === par(lv, 'common', 'Tempo').offset ? 5 : i === par(lv, 'common', 'Tempo').offset + 1 ? 10 : v)), 90, c); assert.equal(readParam(sd, tempo), want); }
  const t = obj('tone'), td = t.init(), [lo, hi] = ['Lower', 'Upper'].map((x) => par(t, 'pmt', `Velocity Range ${x}`, 'Partial 2'));
  writeParam(td, hi, 40); writeParam(td, lo, 90); assert.deepEqual([readParam(td, lo), readParam(td, hi)], [90, 90]);
});

test('translators: exact within the JUNO-Gi, the main settings for other instruments', () => {
  for (const key of ['live', 'studio', 'tone', 'kit']) {
    const o = obj(key), d = fill(o), c = o.toCommon(d);
    assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d), key);
    const r = o.fromCommon({ ...c, extra: {} }, o.init());
    assert.equal(r.data.length, o.size); assert.ok(r.report.mapped.length, key);
  }
  // a PCM tone goes to the INTEGRA-7 and back with its main settings
  const o = obj('tone'), d = o.init(), pcm = integra.objects.find((x) => /PCM synth/i.test(x.label ?? x.page) && x.toCommon), cut = par(o, 't0', 'Cutoff Frequency');
  writeParam(d, cut, 64);
  const there = pcm.fromCommon(o.toCommon(d), pcm.init()).data, back = o.fromCommon({ ...pcm.toCommon(there), extra: {} }, o.init()).data;
  assert.equal(readParam(back, cut), 64);
  const lv = obj('live').toCommon(obj('live').init()), st = obj('studio').toCommon(obj('studio').init());
  assert.deepEqual([lv.parts.length, st.parts.length], [4, 16]);
});

test('voice reserves: 0 to 63 and FULL, at the addresses of the MIDI Implementation', async () => {
  const { default: unit } = await import('../js/devices/defs/roland-juno-gi.js');
  for (const [key, group, at] of [["live", 4, [33554465, 33554466, 33554467, 33554468]], ["studio", 16, [50331672, 50331673, 50331674, 50331675, 50331676, 50331677, 50331678, 50331679, 50331680, 50331681, 50331682, 50331683, 50331684, 50331685, 50331686, 50331687]]]) {
    const list = unit.objects.find((o) => o.key === key).params.filter((p) => p.group === 'Voice reserve');
    assert.deepEqual(list.map((p) => p.address), at);
    const p = list[0], d = unit.objects.find((o) => o.key === key).init();
    d[p.offset] = 64;
    assert.equal(p.read(d), 64);
    assert.equal(list.length, group);
    assert.deepEqual([p.min, p.max, p.format ? p.format(64) : p.options.find(([v]) => v === 64)[1]], [0, 64, 'FULL']);
  }
});
