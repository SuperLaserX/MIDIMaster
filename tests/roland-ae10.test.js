// The Roland Aerophone AE-10 editor (roland-ae10.js, roland-sn-blocks.js) with its simulator: the part a tone page edits, tone lists,
// breath and thumb control, instruments, waves, effects, names, files, translators, and the things the unit must never get.
// What the unit's own OS does with the messages: tests/roland-ae10-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import * as FW from '../js/devices/defs/roland-ae10-fw.js';
import { SCALES, INSTRUMENTS as I7 } from '../js/devices/defs/roland-integra7-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-ae10.js';
import integra from '../js/devices/defs/roland-integra7.js';
import { step as nextSeed } from './helpers/random.js';

const ctx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
const ALL = def.objects.map((o) => o.key);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const addrOf = (m) => addrToInt(Array.from(m.slice(8, 12)));
const DT = (a, data) => Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a), data));
const split = (bytes) => { const out = []; for (let i = 0; i < bytes.length;) { const e = bytes.indexOf(0xf7, i); out.push(Uint8Array.from(bytes.slice(i, e + 1))); i = e + 1; } return out; };

/** The simulator behind the calls an object's fetch and the slots make. */
function unit() {
  T.reset();
  const sim = def.simulate(), sent = [], toasts = [], c = ctx();
  const client = { request: async (bytes, { collect }) => { sent.push(Array.from(bytes)); for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) collect({ raw: Uint8Array.from(m) }); } };
  const g = { client, demo: true, connected: true };
  const api = { g, ctx: c, toast: (t) => toasts.push(t), send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } };
  return { sim, sent, api, ctx: c, toasts };
}
let seed = 11;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const any = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p; return q.hidden || q.readOnly ? null : q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1); };
/** Every parameter somewhere in its range; effect and instrument parameters in the range of their type. */
function fill(o) {
  const d = o.init(), first = (p) => p.fx || p.picker;
  for (const p of [...o.params.filter(first), ...o.params.filter((p) => !first(p) && !p.hidden)]) {
    const v = any(p, d);
    if (v === null) continue;
    writeParam(d, { ...p, dynamic: undefined, options: undefined, min: -1e9, max: 1e9 }, v); p.after?.(d, v, ctx());
  }
  return d;
}

test('the blocks are the sizes the OS answers with, and every byte has one parameter or a kept first value', () => {
  const sizes = { studio: 147 + 145 + 84 + 99 + 145 + 4 * (1 + 68), acoustic: 70 + 145, pcm: 80 + 145 + 41 + 154 * 4 + 60, kit: 18 + 145 + 88 * 195 + 50, system: 83 + 43 };
  for (const key of ALL) {
    const o = obj(key), built = T.BUILT[key], owner = new Array(o.size).fill(0);
    assert.equal(o.size, sizes[key], key);
    for (const [at, n] of built.fixed) for (let i = 0; i < n; i++) owner[at + i]++;
    const width = (p) => (p.program ? 3 : !p.picker ? p.nibbles || 1 : /Wave Group/.test(p.label) ? 5 : 2);
    for (const p of o.params) for (let i = 0; i < width(p); i++) owner[p.offset + i]++;
    assert.equal(owner.filter((x) => x === 0).length, 0, `${key}: bytes without a parameter`);
    assert.equal(owner.filter((x) => x > 2).length, 0, `${key}: bytes with more than one parameter`);
  }
  assert.deepEqual(['studio', ...T.KINDS].map((k) => T.BUILT[k].parts.length), [13, 2, 8, 91]);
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
      if (p.options) { assert.ok(p.options.some(([x]) => x === v), `${key} ${p.key} ${p.label}: ${v} is not in its list`); assert.equal(new Set(p.options.map(([x]) => x)).size, p.options.length, `${key} ${p.label}: a value twice`); } else { assert.ok(v >= p.min && v <= p.max, `${key} ${p.key} ${p.label}: ${v} outside ${p.min}..${p.max}`); if (p.format) for (const x of [p.min, v, p.max]) assert.equal(typeof p.format(x), 'string', `${key} ${p.label}`); }
      if (/Source$|Channel$|Assign( \d)?$|Tone$|Wave (Left|Right)|Instrument$/.test(p.label)) assert.ok(p.options, `${key} ${p.label} is a list`);
      const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!names.has(k), `${key}: ${k} twice`); names.add(k); // no two controls of a card with one name
    }
  }
  const st = obj('studio'), pcm = obj('pcm'), pt = (l) => par(st, 'p0', l);
  assert.deepEqual([pt('Receive Channel').options[15], pt('Pitch Bend Range').format(25), pt('Portamento Time').format(128), par(obj('system'), 'system', 'Studio Set Control Channel').options.slice(-2)], [[15, '16'], 'TONE', 'TONE', [[15, '16'], [16, 'OFF']]]);
  assert.deepEqual([127, 128, 134, 149].map((v) => par(pcm, 't0', 'Rate', 'LFO 1').format(v)), ['127', '64thTri', '16th', 'Double']);
  const lanes = findStepLanes(pcm.params.filter((p) => p.section === 't0' && p.group === 'LFO step'), 'LFO step', true);
  assert.deepEqual([lanes.lanes.length, lanes.length], [1, 16]);
  for (const [k, s] of [['pcm', 't0'], ['kit', 'k36']]) for (const card of ['Filter', 'Amplifier']) assert.ok(obj(k).groupInfo[card].envelope(obj(k).params.filter((p) => p.section === s && p.group === card)), `${k} ${card}`);
});

test('breath, bite and thumb: the twelve cards at the addresses of Roland\'s document, with the texts of the display', () => {
  const o = obj('studio'), d = o.init(), cards = ['Breath', 'Bite', 'Up', 'Down', 'Left', 'Right'].flatMap((x) => [`${x} 1`, `${x} 2`]);
  assert.deepEqual([...new Set(o.params.filter((p) => p.section === 'control').map((p) => p.group))], cards);
  const at = (card, l) => par(o, 'control', l, card).address - T.STUDIO;
  assert.deepEqual([at('Down 2', 'Assign'), at('Down 2', 'Min'), at('Down 2', 'Max'), at('Down 2', 'Toggle'), at('Right 2', 'Max')], [0x71, 0x72, 0x73, 0x74, 0x83]); // 00 71 to 00 74, 01 03
  const texts = new Map(par(o, 'control', 'Assign', 'Breath 1').dynamic(d).options);
  assert.deepEqual([0, 1, 11, 95, 96, 97, 98, 109, 110, 122, 123, 124].map((v) => texts.get(v)), ['OFF', 'CC01', 'CC11', 'CC95', 'BEND', 'AFT', 'H.-8', 'H.-2-', 'H.1', 'H.8', 'TONE', 'BND.E']);
  assert.ok(!texts.has(32) && !texts.has(125));
});

test('waves: the internal ones have names, those of the preset tones numbers', () => {
  assert.deepEqual([FW.WAVES.length, FW.TONES.length, FW.PRESETS.length, FW.KITS.length], [853, 107, 128, 20]);
  for (const [k, s, g] of [['pcm', 't1', 'Wave'], ['kit', 'k40', 'Wave 3']]) {
    const o = obj(k), d = o.init(), group = par(o, s, 'Wave Group', g), left = par(o, s, 'Wave Left / Mono', g);
    assert.equal(left.dynamic(d).options.length, 854);
    writeParam(d, group, 16384 + 83);
    assert.deepEqual(Array.from(d.slice(group.offset, group.offset + 5)), [1, 0, 0, 5, 3]);
    assert.deepEqual([left.dynamic(d).options.length, left.dynamic(d).options[7][1]], [197, 'Wave 7']);
    const m = group.send(0, ctx(), d);
    assert.deepEqual([addrOf(m), m.length - 14], [group.address, 5]);
  }
});

test('an instrument shows its own settings and brings its first values', () => {
  assert.deepEqual(FW.INSTRUMENTS, I7.map((x) => x.slice(0, 3)), 'the instruments of the INTEGRA-7 with its expansions');
  const o = obj('acoustic'), d = o.init(), inst = par(o, 'common', 'Instrument'), by = (name) => { const x = FW.INSTRUMENTS.find((r) => r[2] === name); return x[0] * 128 + x[1]; };
  const shown = () => o.params.filter((p) => /^Modify/.test(p.plain)).map((p) => ({ ...p, ...p.dynamic(d) })).filter((p) => !p.hidden);
  writeParam(d, inst, by('Oboe')); const m = inst.send(by('Oboe'), ctx(), d);
  assert.deepEqual([addrOf(m), m.length - 14], [A('19 01 00 20'), 34]);
  assert.deepEqual(shown().map((p) => p.label), ['Noise Level', 'Growl Sens', 'Play Scale', 'Scale Key', 'Glide', 'Variation']);
  for (const x of FW.INSTRUMENTS) { const v = x[0] * 128 + x[1]; writeParam(d, inst, v); inst.after(d, v); for (const p of shown()) { const now = readParam(d, p); assert.ok(p.label && (p.options ? p.options.some(([y]) => y === now) : now >= p.min && now <= p.max), `${x[2]} ${p.label} ${now}`); } }
});

test('effects: a new type sends its first values', () => {
  assert.deepEqual(Object.entries(FW.FX).map(([k, l]) => `${k} ${l.length}`), ['mfx 80', 'chorus 4', 'reverb 6']);
  const st = obj('studio'), d = st.init(), c = ctx();
  for (const [group, base, n] of [['MFX1', '18 00 02 00', 128], ['MFX2', '18 00 08 00', 128]]) assert.deepEqual(par(st, 'fx', 'MFX Type', group).send(5, c, d).map((m) => [addrOf(m), m.length - 14]), [[A(base), 1], [A(base) + 17, n]]);
  assert.deepEqual(par(obj('kit'), 'mfx', 'MFX Type').send(5, c, obj('kit').init()).map(addrOf), [A('19 0F 02 00'), A('19 0F 02 11')]);
});

test('the page takes the first part that plays its kind of tone; a part chosen on the page stays', async () => {
  const { sim, api, ctx: c } = unit();
  for (const [kind, n] of [['acoustic', 0], ['pcm', 1], ['kit', 2]]) {
    const d = await obj(kind).fetch(api);
    assert.deepEqual([d.length, T.target[kind].part, sim.kind(n)], [obj(kind).size, n, kind]);
  }
  assert.deepEqual(obj('pcm').target.options(), [['0', 'Part 1 (SN acoustic)'], ['1', 'Part 2 (PCM)'], ['2', 'Part 3 (PCM kit)'], ['3', 'Part 4']]);
  obj('pcm').target.set('0'); await assert.rejects(obj('pcm').fetch(api), /Part 1 plays an SN acoustic tone\. Choose another part, or a PCM synth tone/);
  const { api: a2 } = unit();
  a2.send(DT(T.partAt(2) + 6, [89, 64, 73])); await assert.rejects(obj('kit').fetch(a2), /No part of the studio set plays a PCM drum kit/);
  // a sound of another kind sent to a part: first the kind's first preset, then the blocks
  T.reset(); T.target.kit.part = 3;
  const d = fill(obj('kit')), msgs = obj('kit').sendAll.build(d, c);
  assert.deepEqual([msgs.length, addrOf(msgs[0]), Array.from(msgs[0].slice(12, 15))], [92, T.partAt(3) + 6, [86, 64, 0]]);
  a2.send(msgs); assert.deepEqual(Array.from(await obj('kit').fetch(a2)), Array.from(d));
  assert.equal(obj('kit').sendAll.build(d, c).length, 91, 'the part is known to play one now');
  T.reset();
});

test('choosing a tone for a part: the unit\'s own tone list and the kits; the page of the tone reads again', async () => {
  const { api, ctx: c, sim } = unit(), st = obj('studio'), d = await st.fetch(api), p = par(st, 'p0', 'Tone');
  c.data.studio = d; c.loaded.add('studio'); c.loaded.add('acoustic');
  const options = p.dynamic(d, c).options;
  assert.equal(options.length, 127); assert.deepEqual(options[0], [T.join3([89, 65, 64]), 'SN acoustic: SopranoSax 1']);
  const kit = options.find(([, s]) => s === 'PCM kit: Rock Kit')[0]; writeParam(d, p, kit); p.after(d, kit, c);
  const m = p.send(kit, c, d); assert.deepEqual([addrOf(m), ...m.slice(12, 15)], [T.partAt(0) + 6, 86, 64, 1]);
  assert.ok(!c.loaded.has('acoustic')); api.send(m); assert.equal(sim.kind(0), 'kit');
  writeParam(d, p, T.join3([89, 0, 5])); assert.equal(p.dynamic(d, c).options.at(-1)[1], 'SN acoustic: User 006');
  writeParam(d, p, T.join3([12, 0, 5])); assert.equal(p.dynamic(d, c).options.at(-1)[1], 'Bank 12/0 program 6');
  T.reset();
});

test('the memory lists: select, edit, names, what plays only', async () => {
  const { api, ctx: c, sim, toasts } = unit();
  for (const kind of ['studio', ...T.KINDS]) {
    const s = obj(kind).slots;
    if (kind !== 'studio') await obj(kind).fetch(api);
    for (const [bank] of s.banks(c)) {
      const n = s.count(bank), names = []; await s.scanBank(api, bank, (i, name) => { names[i] = name; });
      assert.equal(names.filter(Boolean).length, n, `${kind} ${bank}`); assert.equal(s.writable(bank), !!T.BANKS[kind][bank].user);
      const d = await s.fetch(api, bank, n - 1); assert.equal(obj(kind).name(d).trimEnd(), names[n - 1].slice(0, 16).trimEnd());
      if (kind === 'studio') { T.reset(); api.send(s.recall(0, 0, c)); } // back to the set that plays every kind
    }
  }
  assert.deepEqual([sim.userWrites(), toasts], [0, []]);
  T.reset();
});

test('whole sends: what plays now only, no studio set selection, everything comes back', async () => {
  let sent = [];
  for (const key of ALL) {
    const { sim, api, sent: out } = unit(), o = obj(key), d = fill(o);
    assert.equal(o.sendAll.memory, false, key);
    if (T.KINDS.includes(key)) await o.fetch(api);
    const msgs = o.sendAll.build(d, ctx());
    for (const m of msgs) { const a = addrOf(m); assert.equal(def.skipOnSend(m), null, key); assert.ok(T.place(a) && !T.place(a).user); assert.ok(a >= T.HELD.at + T.HELD.n, `${key}: the bytes that load a studio set`); }
    const before = key === 'system' ? await o.fetch(api) : null;
    api.send(msgs);
    const back = await o.fetch(api);
    if (before) for (let i = 0; i < T.HELD.n; i++) d[i] = before[i];
    assert.deepEqual(Array.from(back), Array.from(d), key);
    for (const p of o.params.filter((x) => !x.hidden).slice(0, 400)) if (!p.picker && !p.program) api.send(p.send(readParam(d, p), api.ctx, d));
    assert.equal(sim.userWrites(), 0); sent = sent.concat(out);
  }
  for (const m of sent) assert.equal(def.skipOnSend(m), null);
  // after the messages that load something, time
  assert.deepEqual([DT(T.partAt(3) + 6, [89, 64, 0]), DT(T.partAt(3), new Array(68).fill(0)), DT(T.partAt(3) + 9, [1]), DT(T.SETUP + 4, [85, 0, 1]), DT(T.toneAt('pcm', 0), [65])].map((m) => def.gapAfter(m)), [200, 200, 0, 500, 0]);
  T.reset();
});

test('files: sounds back from their messages, stored sounds named, the wrong messages left out on the way to the unit', () => {
  for (const key of ALL) {
    const o = obj(key), d = fill(o), msgs = split(o.toSyx(d, ctx()));
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !integra.recognise(m)));
  }
  const { sim, api } = unit(), run = (re) => def.fullDump.filter((s) => re.test(s.label)).flatMap((s) => sim.handle(Uint8Array.from(s.bytes(api.ctx)))).map((m) => Uint8Array.from(m));
  const dump = run(/^Stored .* 012$/), items = def.libraryItems(dump);
  assert.deepEqual(items.map((i) => `${i.label}|${i.object}|${i.name.trim()}|${i.msgs.length}`), ['Stored Studio set 012|studio|INIT STUDIO|13', 'Stored SN acoustic tone 012|acoustic|INIT TONE|2', 'Stored PCM synth tone 012|pcm|INIT TONE|8', 'Stored PCM drum kit 012|kit|INIT KIT|91']);
  for (const i of items) assert.equal(obj(i.object).fromSyx(i.msgs).length, obj(i.object).size, i.label);
  for (const m of dump) assert.equal(def.skipOnSend(m), null); // they go through the store, which asks first (the -store test)
  assert.equal(def.tidySend(dump.map((m) => Array.from(m))).length, dump.length);
  assert.equal(def.fullDump.length, 7 + 100 + 128 + 256 + 16); assert.ok(def.fullDump.every((s) => s.entry));
  const now = def.requests.flatMap((s) => sim.handle(Uint8Array.from(s.bytes(api.ctx)))).map((m) => Array.from(m)), safe = def.tidySend(now);
  assert.deepEqual([now.length, safe.length, addrOf(safe[0]), safe[0].length - 14], [2 + 13 + 2 * 2 + 8 + 91, now.length, T.SETUP + 7, 76]);
  // parts 5 to 16 load no tone, and the areas after the four parts' tones are leftovers; 0F 00 10 10 stores on the INTEGRA-7 and does nothing here
  for (const a of ['0F 00 10 10', '0F 00 00 10', '10 00 00 00', '18 00 24 00', '18 00 2F 06', '18 00 0A 00', '1A 00 00 00', '1C 60 00 00', '19 04 00 00']) assert.match(def.skipOnSend(DT(A(a), [1])), /does not write/, a);
  for (const a of ['2F 00 01 20', '30 00 01 00', '40 00 01 00', '50 00 01 00']) assert.match(def.skipOnSend(DT(A(a), [1, 1])), /stored/, a);
  assert.match(def.skipOnSend(DT(A('0F 00 10 01'), [1])), /user memory/);
  for (const a of ['10 00 00 00', '0F 00 10 10', '0F 00 03 02', '51 00 00 00']) assert.match(def.skipOnSend(rq1(MODEL, 0x10, intToAddr(A(a)), 64)), /outside/, a);
  assert.match(def.describe(Uint8Array.from(now.find((m) => m.length - 14 === 50))), /^AE-10 DT1 [0-9A-F ]{11} \(50 bytes\): Part 3: PCM drum kit$/);
});

test('names: 16 characters for a studio set and an SN acoustic tone, 12 for the others and for a key', () => {
  for (const [key, n] of [['studio', 16], ['acoustic', 16], ['pcm', 12], ['kit', 12]]) {
    const o = obj(key), d = o.init(), f = [].concat(o.nameField)[0]; f.set(d, 'A long name that goes on');
    assert.equal(o.name(d).trimEnd(), 'A long name that goes on'.slice(0, n).trimEnd()); assert.equal(f.length, n);
    assert.ok(f.send(d, ctx(), o.init()).every((m) => T.place(addrOf(m)).object === key), key);
  }
});

test('what the unit sets by itself, the editor sets too: limits that push each other, the notes of a scale tune type', () => {
  assert.deepEqual(FW.SCALES, SCALES);
  const { sim } = unit(), get = (a, n) => sim.handle(Uint8Array.from(rq1(MODEL, 0x10, intToAddr(a), n))).flatMap((m) => Array.from(m.slice(12, -2)));
  T.target.pcm.part = 1;
  const o = obj('pcm'), d = o.init(), [lo, hi] = ['Lower', 'Upper'].map((x) => par(o, 'pmt', `Keyboard Range ${x}`, 'Partial 2')), at = T.toneAt('pcm', 1) + lo.address - T.BUILT.pcm.parts[0].address;
  for (const [p, v, want] of [[lo, 40, [40, 127]], [hi, 80, [40, 80]], [lo, 100, [100, 100]], [hi, 10, [10, 10]]]) { writeParam(d, p, v); sim.handle(Uint8Array.from(p.send(v, ctx(), d))); assert.deepEqual([[readParam(d, lo), readParam(d, hi)], get(at, 2)], [want, want]); }
  const st = obj('studio'), s = st.init(), p2 = (l) => par(st, 'p1', l, 'Scale tune'), notes = () => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((l) => readParam(s, p2(l)));
  writeParam(s, p2('Type'), 3); writeParam(s, p2('Key'), 2); p2('Key').after(s, 2, ctx());
  assert.deepEqual(notes(), [15, -14, -2, 31, 2, 13, -16, -4, 29, 0, 11, -18]); // the OS's
  sim.handle(DT(T.partAt(1) + 0x2b, [3, 2])); assert.deepEqual(get(T.partAt(1) + 0x2d, 12).map((v) => v - 64), notes());
  sim.handle(DT(T.partAt(1) + 0x30, [70])); assert.deepEqual(get(T.partAt(1) + 0x2b, 1), [0], 'a note sets the type to CUSTOM');
  T.reset();
});

test('translators: exact within the AE-10, the main settings for other instruments, the INTEGRA-7 included', () => {
  for (const key of ['studio', ...T.KINDS]) {
    const o = obj(key), d = fill(o), c = o.toCommon(d);
    assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d), key);
    const r = o.fromCommon({ ...c, extra: {} }, o.init()); assert.equal(r.data.length, o.size); assert.ok(r.report.mapped.length, key);
  }
  const st = obj('studio'), r = st.fromCommon({ kind: 'performance', parts: [{ level: 0.5 }, { rhythm: true }, {}, {}, {}] }, st.init());
  assert.deepEqual(Array.from(r.data.slice(T.PART[1].offset + 6, T.PART[1].offset + 9)), [86, 64, 0]);
  assert.match(r.report.dropped.join(), /1 parts beyond the 4/); assert.match(r.report.approximated.join(), /part 2 plays the first PCM drum kit/);
  const pcm = obj('pcm'), i7 = integra.objects.find((x) => x.key === 'pcm'), d = pcm.init();
  writeParam(d, par(pcm, 't0', 'Cutoff Frequency'), 64); writeParam(d, par(pcm, 't0', 'Wave Left / Mono'), 1);
  const there = i7.fromCommon(pcm.toCommon(d), i7.init()).data, back = pcm.fromCommon(i7.toCommon(there), pcm.init()).data;
  assert.equal(readParam(back, par(pcm, 't0', 'Cutoff Frequency')), 64); assert.equal(pcm.toCommon(d).osc[0].wave, `rom:${FW.WAVES[0]}`);
  const ac = obj('acoustic'), oboe = ac.fromCommon({ kind: 'patch', name: 'X', osc: [{ wave: 'rom:Oboe' }] }, ac.init()); assert.equal(ac.toCommon(oboe.data).osc[0].wave, 'rom:Oboe');
});
