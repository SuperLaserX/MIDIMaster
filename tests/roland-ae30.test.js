// Roland AE-30 and AE-20 (js/devices/defs/roland-ae30-core.js): addresses, banks, assignments, pages, stores, complete dump,
// files and translators in the simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ae30, { _test as T } from '../js/devices/defs/roland-ae30.js';
import ae20, { _test as T20 } from '../js/devices/defs/roland-ae20.js';
import { parseDt1, addrToInt, intToAddr, dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam, parseParam } from '../js/core/model/memmap.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k, def = ae30) => def.objects.find((o) => o.key === k);
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx(), lose = (m) => m) => {
  const send = (b) => { for (const m of Array.isArray(b) && b.length && typeof b[0] !== 'number' ? b : [b]) S.handle(Uint8Array.from(m)); };
  return { ctx: c, toast() {}, send, g: { demo: true, client: {
    async send(b) { send(b); },
    async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b)) ?? []) { const m = lose(Uint8Array.from(x)); if (m) collect({ raw: m }, m); } if (complete && !complete()) throw new Error('No answer'); },
  } } };
};
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const change = (o, d, key, v, c = ctx()) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
const sent = (m) => { assert.equal(m.length, 1); const p = parseDt1(m[0], T.MODEL); assert.ok(p.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };

test('addresses, identity and messages are those the MIDI Implementation prints', () => {
  const A = T.A;
  assert.deepEqual([hex(A.address('scenes', 599)), hex(A.address('presets', 479)), hex(A.address('parttone', 3))], ['44 57 00 00', '53 5f 00 00', '02 03 00 00']);
  assert.deepEqual([ae30.identity, ae20.identity], [{ family: [0x7d, 3], model: [0, 0] }, { family: [0x7d, 3], model: [1, 0] }]);
  assert.equal(bytes(ae30.requests[1].bytes(ctx())[0]), 'f0 41 10 00 00 00 7d 11 01 00 00 00 00 00 00 5a 25 f7');
  assert.deepEqual(T.SCENE.blocks.map((b) => [hex(b.addr), b.size]).filter(([a]) => ['00 00 11 00', '00 00 24 00', '00 00 34 00', '00 00 58 00', '00 00 61 00', '00 00 73 00'].includes(a)), [['00 00 11 00', 64], ['00 00 24 00', 32], ['00 00 34 00', 101], ['00 00 58 00', 144], ['00 00 61 00', 46], ['00 00 73 00', 144]]);
  assert.deepEqual([T.SYSTEM.block('Fingering', 35), T.SYSTEM.block('Favorite', 11)].map((b) => hex(b.addr)), ['00 00 48 60', '00 00 60 2c']);
  assert.ok(T.SCENE.blocks.every((b, i, l) => !i || b.addr >= l[i - 1].addr + l[i - 1].size), 'no two blocks share addresses');
  assert.ok(T.SYSTEM.blocks.every((b, i, l) => !i || b.addr >= l[i - 1].addr + l[i - 1].size));
  const o = obj('scene');
  assert.deepEqual(sent(change(o, o.init(), 'part2_part_level', 90)), ['01 00 31 05', [90]]);
  assert.deepEqual(sent(change(o, o.init(), 'scene_tempo', 12345)), ['01 00 00 10', [3, 0, 3, 9]]);
  assert.deepEqual(sent(change(o, o.init(), 'midi_motion2_curve', 11)), ['01 00 24 17', [11]]);
  assert.deepEqual(sent(change(obj('system'), obj('system').init(), 'fing36_fingering_setting', 0x8abcdef)), ['00 00 48 68', [0, 8, 10, 11, 12, 13, 14, 15]]);
});

test('every setting of every page starts inside its range or list, and has a tab and a card', () => {
  for (const def of [ae30, ae20]) for (const o of def.objects) {
    const d = o.init(); const seen = new Set(); const cards = new Set(o.layout?.map((l) => l.group));
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      if (o.layout && o.key !== 'tone') assert.ok(cards.has(p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('the AE-20 neither shows nor asks for what the document marks "Only for AE-30"', () => {
  const a = new Set(T.SCENE.blocks.map((b) => hex(b.addr))); const b = new Set(T20.SCENE.blocks.map((x) => hex(x.addr)));
  assert.deepEqual([...a].filter((x) => !b.has(x)), ['00 00 11 00', '00 00 12 00', '00 00 23 00', '00 00 24 00']);
  for (const k of ['scene', 'system']) {
    const words = (def) => obj(k, def).params.map((p) => `${p.group} ${p.label}`).join('\n');
    assert.match(words(ae30), /Motion|Thumb Pad/); assert.doesNotMatch(words(ae20), /Motion|Thumb Pad|Int\. H/);
  }
  const names = (def) => par(obj('scene', def), 'int_s11_function').options.map((x) => x[1]);
  assert.ok(names(ae30).includes('Key Set') && !names(ae20).includes('Key Set') && names(ae20).includes('X-Fade'));
  assert.deepEqual(par(obj('scene'), 'midi_s11_function').options.slice(-3).map((x) => x[1]), ['Drone Sw', 'Harmony Sw', 'Start(FA)/Stop(FC)']);
  assert.deepEqual(['After Touch', 'Start(FA)/Stop(FC)', 'Scale Tune Sw'].map((n) => T.FUNC.indexOf(n)), [97, 113, 117], 'the list goes on after the 113 that the range column prints');
});

test('tones: bank and program go out together; an undocumented bank is shown as it is', () => {
  for (const g of T.TONE_BANKS) for (const i of [0, g.count - 1]) { const x = T.toneAt(T.toneBytes(g, i)); assert.ok(x.group === g && x.i === i, g.name); }
  assert.deepEqual(T.toneBytes(T.TONE_BANKS[0], 511), [71, 11, 127]);
  const o = obj('scene'); const d = o.init();
  assert.deepEqual(sent(change(o, d, 'part5_tone_bank', 4)), ['01 00 34 02', [89, 66, 0]]);
  d.set([1, 2, 3], T.TONE_OFF[2]);
  assert.ok(view(par(o, 'part3_tone_bank'), d).options.some(([, n]) => n === 'Bank 1 / 2'));
});

test('scenes: called up by bank select, read, stored with a question; presets are read only', async () => {
  const S = ae30.simulate(); const api = apiOn(S); const o = obj('scene');
  assert.equal(o.name(await o.fetch(api)), 'Demo Scene');
  assert.deepEqual(o.slots.recall(2, 7), [[0xb0, 0, 85], [0xb0, 32, 2], [0xc0, 7]]);
  await o.slots.play(api, 2, 7);
  assert.equal(o.name(await o.fetch(api)), 'User Scene 108');
  const d = await o.slots.fetch(api, 11, 49);
  assert.equal(o.name(d), 'User Scene 600'); assert.equal(await o.slots.fetchName(api, 11, 49), 'User Scene 600');
  o.setName(d, 'Mine');
  assert.match(o.slots.storeQuestion(11, 49, { ...ctx(), names: { scene: new Map([['11:49', 'Old']]) } }, d), /Store "Mine" as user scene U12-50\? It holds "Old"/);
  for (const m of o.slots.store(11, 49, ctx(), d)) S.handle(Uint8Array.from(m));
  assert.deepEqual(await o.slots.fetch(api, 11, 49), d);
  assert.deepEqual([o.slots.writable(11), o.slots.writable(12), o.slots.count(12)], [true, false, 480]);
  await o.slots.play(api, 12, 479);
  assert.equal(o.name(await o.fetch(api)), 'Preset 480');
});

test('one change each way on every page, and numbers typed as they are shown', async () => {
  for (const def of [ae30, ae20]) {
    const S = def.simulate(); const api = apiOn(S);
    for (const [k, key, v] of [['scene', 'int_breath8_function', 11], ['scene', 'dly_type', 6], ['scene', 'ifx_type', 23], ['scene', 'ext2_ext_velocity', 128], ['system', 'fav12_bank', 75], ['system', 'sys_fingering_mode', 7], ['system', 'midi_ta2_mode', 0], ['now', 'now_drone_switch', 1], ['tone', 'c_level', 99]]) {
      const o = obj(k, def); const d = await o.fetch(api);
      for (const m of change(o, d, key, v)) S.handle(Uint8Array.from(m));
      assert.deepEqual(await o.fetch(api), d, `${k} ${key}`);
      assert.equal(readParam(d, view(par(o, key), d)), v);
    }
  }
  const s = obj('scene');
  assert.deepEqual([0, 1, 65, 128].map((v) => formatParam(par(s, 'ext1_ext_pan'), v)), ['OFF', 'L64', '0', '63R']);
  assert.deepEqual([0, 1, 128].map((v) => formatParam(par(s, 'ext1_ext_velocity'), v)), ['Tongued', 'Fixed 0', 'Fixed 127']);
  assert.equal(parseParam(par(obj('system'), 'fing01_fingering_setting'), '8ABCDEF'), 0x8abcdef);
  assert.deepEqual([-1000, 0, 1000].map((v) => formatParam(par(obj('system'), 'sys_master_tune'), v)), ['415.3 Hz', '440.0 Hz', '466.2 Hz'], 'the guide\'s own ends');
});

test('complete dump: system, the scene and tones that play, 600 user scenes; a lost block is asked for again', async () => {
  const R = ae30.requests;
  assert.equal(R.length, 1 + 1 + 4 + 600);
  const S = ae30.simulate(); const c = ctx();
  const results = [R[0], R[1], R[2], R[10]].map((step) => { const messages = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(step.expect(messages), step.label); return { step, label: step.label, messages, count: messages.length }; });
  assert.deepEqual(ae30.libraryItems(results.flatMap((r) => r.messages)).map((i) => [i.object, i.name]), [['system', ''], ['scene', 'Demo Scene'], ['tone', 'Demo Tone 1'], ['scene', 'User Scene 5']]);
  results[1].messages.splice(9, 1); results[1].count -= 1;
  assert.equal(R[1].expect(results[1].messages), false);
  await ae30.afterFullDump({ ctx: c, client: apiOn(S, c).g.client, results });
  assert.ok(R[1].expect(results[1].messages));
  assert.equal(ae30.recognise(Uint8Array.from(dt1([0, 0, 0, 0x52], 0x10, [1, 0, 0, 0], [66]))), false, 'an AX-Edge message');
});

test('Head Library: a scene comes back whole, goes between the two models by address, and takes parts from others', () => {
  const [a, b] = [obj('scene'), obj('scene', ae20)]; const d = a.init();
  const put = (o, x, k, v) => writeParam(x, view(par(o, k), x), v);
  put(a, d, 'rev_level', 77); put(a, d, 'int_motion1_function', 5); put(a, d, 'part2_part_switch', 1);
  assert.deepEqual(a.fromCommon(a.toCommon(d), a.init()).data, d);
  const x = b.fromCommon(a.toCommon(d), b.init());
  assert.equal(readParam(x.data, par(b, 'rev_level')), 77); assert.match(x.report.dropped.join(), /Thumb pad and motion/);
  const y = a.fromCommon(b.toCommon(x.data), d);
  assert.deepEqual(y.data, d, 'what the AE-20 has not keeps its setting');
  const c = a.toCommon(d); delete c.extra; c.parts[1].rhythm = true; c.effects = { delay: { level: 0.5 } };
  const z = a.fromCommon(c, a.init());
  assert.equal(T.toneAt(z.data, T.TONE_OFF[1]).group.name, 'Drum Kit');
  assert.deepEqual(['dly_type', 'dly_switch', 'dly_level'].map((k) => readParam(z.data, par(a, k))), [4, 1, 64]);
});
