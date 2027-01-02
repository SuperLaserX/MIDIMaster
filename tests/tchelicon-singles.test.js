// The TC-Helicon pedals without presets: messages, values, the refused ones, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDef } from '../js/devices/registry.js';
import { UNITS, textsOf } from '../js/devices/defs/tchelicon-singles-table.js';
import { makeSingle } from '../js/devices/defs/tchelicon-singles.js';

const IDS = { c1: 'voicetone-c1', d1: 'voicetone-d1', e1: 'voicetone-e1', h1: 'voicetone-h1', r1: 'voicetone-r1', t1: 'voicetone-t1', x1: 'voicetone-x1', hs: 'harmony-singer', hs2: 'harmony-singer-2', mm: 'mic-mechanic', mm2: 'mic-mechanic-2', dup: 'duplicator', cm: 'critical-mass', talk: 'talkbox-synth' };
const all = Object.keys(IDS).map((id) => [id, makeSingle(id, { coverage: '' })]), hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' ');

test('every pedal is registered, with a product number of its own', async () => {
  assert.deepEqual(Object.keys(UNITS).sort(), Object.keys(IDS).sort()); assert.equal(new Set(Object.values(UNITS).map((u) => u.model)).size, 14);
  for (const [id, name] of Object.entries(IDS)) { const def = await loadDef(`tchelicon-${name}`); assert.equal(def.sysex.model, UNITS[id].model); assert.ok(def.coverage.includes('emulator')); }
});

test('the table: ranges, texts, groups', () => {
  for (const [id, u] of Object.entries(UNITS)) {
    assert.equal(new Set(u.values.map((v) => v.n)).size, u.values.length, id); assert.equal(new Set(u.values.map((v) => `${v.section}|${v.group}|${v.label}`)).size, u.values.length, id);
    for (const v of u.values) { assert.ok(v.lo <= v.def && v.def <= v.hi, `${id} ${v.n}`); const l = textsOf(v); if (l) assert.equal(l.length, v.hi - v.lo + 1, `${id} ${v.n}`); assert.ok(u.order.includes(v.group)); }
    const last = u.values.findLastIndex((v) => v.loads); assert.ok(u.values.slice(0, last + 1).every((v) => v.loads), `${id}: what sets other values goes first`);
  }
});

test('messages: one value read, one value set, negative numbers', () => {
  const { M } = makeSingle('c1'); assert.equal(hex(M.askValue(200)), 'f0 00 01 38 00 63 47 01 48 f7'); assert.equal(hex(M.valueMessage(14, -50)), 'f0 00 01 38 00 63 22 00 0e 7f 7f 7f 4e f7');
  assert.deepEqual(M.parse(M.valueMessage(14, -50)), { what: 'value', n: 14, v: -50 }); assert.deepEqual(M.parse(M.valueMessage(9, 1200)), { what: 'value', n: 9, v: 1200 }); assert.equal(M.parse(makeSingle('d1').M.askValue(1)), null, 'another pedal');
});

test('a whole sound goes out and comes back', () => {
  for (const [id, { def, M }] of all) {
    const d = M.init(); M.VALUES.forEach((v, i) => M.setVal(d, i, v.lo + (7 * i) % (v.hi - v.lo + 1))); const msgs = M.messages(d); assert.equal(msgs.length, M.VALUES.length); assert.ok(msgs.every((m) => def.skipOnSend(m) === null), id);
    assert.ok(M.equal(M.collect(msgs), d), id); const o = def.objects[0]; assert.ok(M.equal(o.fromSyx(msgs), d)); assert.ok(o.params.every((p) => { const x = Uint8Array.from(d); p.set(x, p.get(d)); return M.equal(x, d); }));
  }
});

test('what can stop the program is refused on every path', () => {
  const all = Object.entries(UNITS).flatMap(([id, u]) => u.stops.map((n) => [id, n])); assert.equal(all.length, 24);
  for (const [id, n] of all) {
    const { def, M } = makeSingle(id), o = def.objects[0], i = M.places.get(n), v = M.VALUES[i]; if (!v) { assert.match(def.neverSend(M.valueMessage(n, 0)), /can stop/); assert.ok(def.skipOnSend(M.valueMessage(n, 0))); assert.equal(o.fromSyx([M.valueMessage(n, 0)]), null); continue; }
    const p = o.params.find((q) => q.id === n), low = v.lo > 0, off = low ? v.lo - 1 : v.hi + 1, bad = M.valueMessage(n, off), good = (d) => M.val(d, i) >= v.lo && M.val(d, i) <= v.hi, raw = M.init(); M.setVal(raw, i, off);
    assert.match(def.neverSend(bad), /can stop/, 'console'); assert.equal(def.neverSend(M.valueMessage(n, v.def)), null); assert.ok(def.skipOnSend(bad), 'send'); assert.ok(good(o.fromSyx([bad])), 'file'); assert.ok(o.sendAll.build(raw).every((m) => !def.neverSend(m)), 'whole sound, undo'); assert.ok(o.sendParam(p, off, raw).every((m) => !def.neverSend(m)), 'live');
    assert.ok(p.options ? p.options.every(([x]) => x >= v.lo && x <= v.hi) : p.min === v.lo && p.max === v.hi, 'control, Generator'); assert.ok(good(o.fromCommon({ extra: { family: 'tchelicon-single', model: def.sysex.model, data: Array.from(raw) } }, M.init()).data), 'Head Library');
  }
  const { def, M } = makeSingle('e1'); for (const op of [0x45, 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.ok(def.neverSend(Uint8Array.from([0xf0, 0, 1, 0x38, 0, def.sysex.model, op, 0, 0, 0xf7]))); assert.equal(def.neverSend(M.askValue(12)), null);
});
test('a number that chooses something is a list', () => {
  for (const id of Object.keys(UNITS)) for (const p of makeSingle(id).def.objects[0].params) if (/style|type|style knob|harmony knob|key knob/i.test(p.label) && !/tune/i.test(p.label)) assert.ok(p.options, `${id}: ${p.group}, ${p.label}`);
  const { def, M } = makeSingle('cm'), p = def.objects[0].params.find((q) => q.label === 'Style knob'), v = M.VALUES[M.places.get(p.id)]; assert.deepEqual(p.options[0], [v.lo, String(v.lo)]); assert.equal(p.options.length, v.hi - v.lo + 1);
});
test('only styles that the pedal has can be set', () => {
  for (const [id, n, last] of [['hs', 44, 2], ['hs', 45, 2], ['hs', 94, 2], ['hs2', 44, 2], ['hs2', 45, 2], ['hs2', 94, 2], ['dup', 138, 2], ['cm', 7, 7]]) {
    const { def, M } = makeSingle(id), o = def.objects[0], i = M.places.get(n), p = o.params.find((q) => q.id === n), bad = M.valueMessage(n, last + 1), d = M.init(); assert.match(M.VALUES[i].label, /tyle/); assert.equal(M.VALUES[i].hi, last, `${id} ${n}`);
    assert.match(def.skipOnSend(bad), /does not know/); p.set(d, last + 5); assert.equal(M.val(d, i), last); assert.ok(M.val(o.fromSyx([bad]), i) <= last, 'file'); assert.ok(o.sendAll.build(d).every((m) => M.parse(m).n !== n || M.parse(m).v <= last), 'send');
  }
});
test('the tuning references that stop the program cannot be set', () => {
  for (const [id, n] of [['h1', 15], ['hs', 10], ['hs2', 10]]) {
    const { def, M } = makeSingle(id), o = def.objects[0], i = M.places.get(n), p = o.params.find((q) => q.id === n), bad = M.valueMessage(n, 17), d = M.init(); assert.equal(M.VALUES[i].hi, 16); assert.match(M.VALUES[i].label, /Tuning reference/);
    assert.match(def.skipOnSend(bad), /does not know/); p.set(d, 20); assert.equal(M.val(d, i), 16); M.setVal(d, i, 20); assert.equal(M.parse(o.sendParam(p, 20, d)[0]).v, 16, 'live'); assert.ok(M.val(o.fromSyx([bad]), i) <= 16, 'file'); assert.ok(o.sendAll.build(d).every((m) => M.parse(m).n !== n || M.parse(m).v <= 16), 'send');
  }
});
test('the delay divisions that stop the program cannot be set', () => {
  for (const [id, pair] of [['e1', [12, 13]], ['mm', [14, 15]], ['mm2', [12, 13]]]) {
    const { def, M } = makeSingle(id), o = def.objects[0];
    for (const n of pair) {
      const i = M.places.get(n), p = o.params.find((q) => q.id === n), bad = M.valueMessage(n, 1); assert.equal(M.VALUES[i].lo, 3); assert.equal(p.options[0][0], 3); assert.equal(p.options[0][1], '4 x 1/4'); assert.match(def.skipOnSend(bad), /does not know/);
      const d = M.init(); p.set(d, 0); assert.equal(M.val(d, i), 3); M.setVal(d, i, 0); assert.equal(M.parse(o.sendParam(p, 0, d)[0]).v, 3, 'live'); assert.ok(o.toSyx(d).length && M.val(o.fromSyx([bad]), i) === 3, 'file'); assert.ok(o.sendAll.build(d).every((m) => M.parse(m).n !== n || M.parse(m).v === 3), 'send');
      const { data } = o.fromCommon({ extra: { family: 'tchelicon-single', model: def.sysex.model, data: Array.from(d) } }, M.init()); assert.equal(M.val(data, i), 3, 'translator');
    }
  }
});

test('messages for presets, updates and tests are refused', () => {
  const { def, M } = makeSingle('t1'); for (const op of [0x45, 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.ok(def.skipOnSend(Uint8Array.from([0xf0, 0, 1, 0x38, 0, 0x60, op, 0, 0xf7])), op.toString(16));
  assert.ok(def.skipOnSend(M.valueMessage(39, 1)), 'a value without use'); assert.ok(def.skipOnSend(M.valueMessage(2, 101)), 'out of range'); assert.equal(def.skipOnSend(M.askValue(2)), null);
});

test('describe names the value and shows it as the page does', () => {
  const e = makeSingle('e1'); assert.equal(e.def.describe(e.M.valueMessage(12, 9)), 'TC-Helicon VoiceTone E1: Delay, Division left is 1/4'); assert.equal(e.def.describe(e.M.valueMessage(3, -61)), 'TC-Helicon VoiceTone E1: Levels, Direct voice level is OFF');
});

test('the translator: reverb and delay go to the shared form and back', () => {
  const r = makeSingle('r1'), o = r.def.objects[0], d = r.M.init(); r.M.setVal(d, r.M.byRole.get('reverb.decay'), 25); const c = o.toCommon(d); assert.equal(c.effects.reverb.time, 2.5); assert.ok(r.M.equal(o.fromCommon(c, r.M.init()).data, d));
  const m = makeSingle('mm2').def.objects[0], M = makeSingle('mm2').M, x = m.fromCommon({ effects: { reverb: { time: 1.5 }, delay: { time: 0.4, feedback: 0.5 } } }, M.init()).data, back = m.toCommon(x); assert.equal(back.effects.reverb.time, 1.5); assert.equal(back.effects.delay.time, 0.4); assert.equal(back.effects.delay.feedback, 0.5);
});

test('the complete dump holds one message for each value and can be sent back', async () => {
  for (const [id, { def, M }] of all) {
    const sim = def.simulate(), d = M.init(); M.VALUES.forEach((v, i) => M.setVal(d, i, v.hi)); M.messages(d).forEach((m) => sim.handle(m)); let last = null; const io = { send: (b) => { last = sim.handle(b)[0]; }, waitFor: async (match) => { await null; return last && match(last) ? last : null; } };
    const msgs = await def.fullDump[0].run(io); assert.equal(msgs.length, M.VALUES.length, id); assert.ok(M.equal(M.collect(msgs), d), id); assert.ok(msgs.every((m) => def.skipOnSend(m) === null)); assert.equal(def.libraryItems(msgs).length, 1);
  }
  await assert.rejects(all[0][1].def.fullDump[0].run({ send: () => {}, waitFor: async () => null }), /No answer/);
});
