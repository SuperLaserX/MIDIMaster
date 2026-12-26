// Roland V-Piano: the editor with its simulator. What the unit's own OS does with the messages: roland-vpiano-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vpiano.js';
import sx from '../js/devices/defs/roland-rd700sx.js';
import { connect, tools } from './helpers/roland-ckp.js';

const T = def._test, { ctx, obj, par, shown, fits, everyByte } = tools(def), S = obj('tone'), U = obj('setup'), Y = obj('system');
const parse = (m) => parseDt1(Uint8Array.from(m), T.MODEL), hex = (m) => Array.from(m.slice(7, 11), (b) => b.toString(16).padStart(2, '0')).join(' '), list = (m) => (!m.length ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const split = (b) => { const out = []; let s = 0; b.forEach((v, i) => { if (v === 0xf7) { out.push(Uint8Array.from(b.slice(s, i + 1))); s = i + 1; } }); return out; };
const same = (a, b) => assert.deepEqual([...a].filter((_, i) => i < T.CURRENT || i >= T.USER), [...b].filter((_, i) => i < T.CURRENT || i >= T.USER));

test('connecting loads the tone, the setup and the system; tones are read, stored, named and selected', async () => {
  const { g, errors, api } = await connect(def, 'roland-vpiano', 'V-Piano');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system', 'tone']); assert.equal(S.name(g.ctx.data.tone), 'Vintage Piano 1');
  const a = api('tone'), d = (await S.slots.fetch(a, 1, 2)).slice(); assert.equal(S.name(d), 'Demo Metal'); assert.equal(await S.slots.fetchName(a, 1, 50), 'Empty');
  await assert.rejects(S.slots.fetch(a, 1, 50), /User tone 051 is empty/);
  S.nameField.set(d, 'My stage'); await a.send(S.slots.store(1, 49, g.ctx, d)); same(await S.slots.fetch(a, 1, 49), d); assert.equal(await S.slots.stored(a, 1, 49, d), true); assert.equal(await S.slots.stored(a, 1, 2, d), false);
  await a.send(S.slots.recall(1, 49, g.ctx)); same(await S.fetch(a), d); await a.send(S.slots.recall(1, 60, g.ctx)); same(await S.fetch(a), d);
  assert.equal(U.params.find((p) => p.key === 'tone').get(await U.fetch(api('setup'))), 77);
  assert.deepEqual([S.slots.slotLabel(0, 4), S.slots.slotLabel(1, 4), S.slots.writable(0), S.slots.writable(1)], ['05', '005', false, true]);
  g.destroy();
});

test('storing writes the user memory and then one message that keeps it', () => {
  const m = S.slots.store(1, 49, ctx, S.init()); assert.deepEqual([hex(m[0]), hex(m.at(-1)), [...parse(m.at(-1)).data]], ['02 31 00 00', '04 00 00 00', [3, 0, 0, 0]]);
  assert.equal(m.slice(0, -1).reduce((n, x) => n + parse(x).data.length, 0), S.size - 176); assert.ok(m.every((x) => parse(x).ok && parse(x).data.length <= 128));
  assert.equal(def.gapAfter(m.at(-1)), 8000); assert.equal(def.gapAfter(Uint8Array.from(def.requests[0].bytes(ctx))), 60); assert.equal(def.sendQuestion(m), 'This overwrites user tone 050 in the memory of the V-Piano.'); assert.equal(def.sendQuestion(T.write('tone', S.init(), 16)), null);
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => { everyByte(); });

test('nothing is written outside the bytes of the manual, and no message deletes or resets', () => {
  const free = [[0x20000000, 14], ...[0, 3, 6, 9, 12, 15, 18, 21].map((k) => [0x20000010 + k, 1]), [0x20000028, 34], [0x20000300, 4], [0x20000400, 7], [0x30000000, 16], ...[0x1b, 0x1e, 0x21, 0x24, 0x27, 0x2a, 0x2d, 0x30].map((k) => [0x30000100 + k, 1]), [0x30000139, 16], [0x30000155, 2], [0x30000160, 3], [0x30000164, 12], [0x30000214, 7], [0x3000402f, 7]];
  const ok = (m) => { const p = parse(m), a = p.addr.reduce((x, b) => x * 256 + b, 0); return p.addr[0] === 3 || free.some(([x, n]) => a >= x && a + p.data.length <= x + n); };
  for (const o of [S, U, Y]) {
    const d = o.init();
    for (const p of o.params) if (!p.hidden) for (const m of list(p.send(readParam(d, p), ctx, d))) if (m[6] === 0x12) { assert.ok(ok(m), `${p.key} ${hex(m)}`); assert.equal(def.skipOnSend(Uint8Array.from(m)), null); }
    for (const m of T.write(o.key, d, 16)) assert.ok(ok(m), hex(m)); assert.equal(o.sendAll.memory, false);
  }
  const dt = (h, x) => { const b = [...h.split(' ').map((s) => parseInt(s, 16)), ...x]; return Uint8Array.from([0xf0, 0x41, 0x10, 0, 0, 0x39, 0x12, ...b, (128 - (b.reduce((a, v) => a + v) & 127)) & 127, 0xf7]); };
  assert.match(def.skipOnSend(dt('20 00 00 10', [1, 0, 127])), /pedal/); assert.match(def.skipOnSend(dt('30 00 01 1c', [0])), /pedal/); assert.match(def.skipOnSend(dt('01 03 00 00', [65])), /preset/);
  for (const x of [[2, 0, 0, 5], [1, 0, 0, 5]]) assert.match(def.skipOnSend(dt('04 00 00 00', x)), /memory/); assert.match(def.skipOnSend(dt('04 00 00 06', [1])), /memory/); assert.equal(def.skipOnSend(dt('04 00 00 00', [3, 0, 0, 0])), null);
});

test('the piano writes its model, and the settings of the 88 keys go out one by one', () => {
  const d = S.init(), p = par(S, 'Tone', 'Piano'); assert.equal(p.options.length, 28); assert.deepEqual([...d.slice(16, 20)], [64, 1, 0, 0]);
  writeParam(d, p, 27); assert.deepEqual([...d.slice(16, 20)], [64, 28, 0, 64]); assert.deepEqual(p.send(27, ctx, d).map((m) => [hex(m), [...parse(m).data].join()]), [['03 00 00 10', '64,28,0,64'], ['03 00 0d 3e', '0,27']]);
  const k = par(S, 'Hammer Hardness of each key', 'C4'); writeParam(d, k, -100); assert.deepEqual([hex(k.send(-100, ctx, d)), [...parse(k.send(-100, ctx, d)).data].join()], ['03 00 08 32', '63,28']);
  const e = par(S, 'Zone 4', 'Gain'); writeParam(d, e, 60); assert.equal(e.format(60), '+12.0 dB'); assert.equal(hex(e.send(60, ctx, d)), '03 00 02 06');
  for (const x of S.layout.filter((l) => / each key$/.test(l.group))) {
    const m = S.groupInfo[x.group].pattern({ params: S.params, data: d }); assert.deepEqual(m.lanes.map((l) => l.label), ['A0 to G#2', 'A2 to G#4', 'A4 to G#6', 'A6 to C8']); assert.ok(m.lanes.every((l) => l.steps.length === 24)); assert.deepEqual([m.lanes[3].steps[15].label, m.lanes[3].blank(15), m.lanes[3].blank(16)], ['C8', false, true]);
    assert.equal(new Set(m.lanes.flatMap((l) => l.steps)).size, 88);
    assert.ok(m.lanes.every((l) => l.steps.every((s) => s && s.min === l.min && s.max === l.max)), x.group); assert.ok(m.lanes[1].steps[0].offset === m.lanes[0].steps[23].offset + 2);
  }
  assert.equal(S.layout.filter((l) => / each key$/.test(l.group)).length, 8); assert.equal(S.groupInfo['User tuning of each key'].pattern({ params: S.params }).lanes[0].parse('+12.5'), 125);
});

test('tone picks: presets and user tones by number and name; a missing tone is said', async () => {
  const p = par(U, 'Tone', 'Tone'), d = U.init(), c = { ...ctx, names: { tone: new Map([['1:0', 'My piano'], ['1:1', 'Empty']]) } }, names = p.dynamic(d, c).options.map(([, s]) => s);
  assert.equal(names.length, 128); assert.deepEqual([names[0], names[27], names[28], names[30]], ['Preset 01 Vintage Piano 1', 'Preset 28 Metallic SB', 'User 001 My piano', 'User 003']);
  writeParam(d, par(U, 'Tone', 'Tone button'), 2); writeParam(d, p, 28); const m = p.send(28, c, d); assert.deepEqual([hex(m[0]), [...parse(m[0]).data].join(), m[1][6], hex(m[1])], ['30 00 02 15', '0,64,0', 0x11, '03 00 00 00']); assert.equal(def.gapAfter(Uint8Array.from(m[0])), 700);
  assert.equal(p.after(d, 28, c), undefined); assert.match(p.after(d, 29, c), /User tone 002 is empty/);
  const x = par(U, 'MIDI', 'Program Change Sent'); assert.equal(x.options.length, 129); assert.equal(readParam(d, x), 128); writeParam(d, x, 9); assert.deepEqual([...parse(x.send(9, ctx, d)).data], [1, 9]); assert.equal(hex(x.send(9, ctx, d)), '30 00 40 34');
});

test('messages of the unit reach the page: a whole tone in eight pieces, and one setting', () => {
  const sim = def.simulate(); let d = S.init(); const back = sim.handle(Uint8Array.from(def.fullDump[11].bytes(ctx))); assert.equal(back.length, 8); assert.equal(S.receive(Uint8Array.from(back[0]), d, ctx), null); // a preset is not the tone that plays
  for (const m of sim.handle(Uint8Array.from(def.requests[0].bytes(ctx)))) d = S.receive(Uint8Array.from(m), d, ctx); assert.equal(S.name(d), 'Vintage Piano 1');
  const y = Y.receive(Uint8Array.from(Y.params.find((p) => p.key === 'touch').send(5, ctx, Y.init().fill(5))), Y.init(), ctx); assert.equal(readParam(y, Y.params.find((p) => p.key === 'touch')), 5);
});

test('dumps: empty user tones are left out and one message keeps the rest; files go there and back', () => {
  assert.equal(def.fullDump.length, 131); assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry).filter(Boolean))], ['Preset tones', 'User tones']);
  const sim = def.simulate(), ask = (i) => sim.handle(Uint8Array.from(def.fullDump[i].bytes(ctx))).map((m) => Uint8Array.from(m)), results = [31, 32, 60].map((i) => ({ label: def.fullDump[i].label, messages: ask(i), count: 8 }));
  def.afterFullDump({ results, ctx }); assert.deepEqual(results.map((r) => [r.count, r.messages.length]), [[8, 8], [9, 9], [0, 0]]); assert.deepEqual([...T.command(results[1].messages[8])], [3, 0, 0, 0]);
  const d = T.demo(1), y = Y.init(), x = U.init(); y[8] = 1; S.nameField.set(x, 'Second'); const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx)), set = split(U.toSyx(x, ctx));
  same(S.fromSyx(one), d); assert.deepEqual([...Y.fromSyx(sys)], [...y]); assert.deepEqual([...U.fromSyx(set)], [...x]);
  for (const m of [...one, ...sys, ...set]) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /V-Piano DT1/); assert.ok(!sx.recognise(m)); }
  const items = def.libraryItems([...one, ...results.flatMap((r) => r.messages), ...ask(60), ...ask(3), ...sys, ...set]);
  assert.deepEqual(items.map((i) => [i.label, i.object, i.name, i.msgs.length]), [['Tone that plays', 'tone', 'Demo Soft Felt', one.length], ['User tone 001', 'tone', 'Demo Grand', 9], ['User tone 002', 'tone', 'Demo Soft Felt', 9], ['Preset tone 01', 'tone', 'Vintage Piano 1', 8], ['System', 'system', '', sys.length], ['Setup that plays', 'setup', 'Second', set.length]]);
  same(S.fromSyx(items[2].msgs), d); assert.match(def.describe(items[2].msgs.at(-1)), /flash memory/);
});

test('values outside the ranges of the unit never leave the editor', () => {
  for (const x of [127, 0]) for (const o of [S, U, Y]) { const d = T.safe(o.key, o.init().map(() => x)); for (const p of o.params) if (!p.readOnly) assert.ok(fits(p, d), `${p.key} ${p.label}`); }
});

test('copying the curve in use to the user tuning', async () => {
  const { g, api } = await connect(def, 'roland-vpiano', 'V-Piano'), a = api('tone'), p = par(S, 'Stretch Tune', 'Lower type'), d = g.ctx.data.tone.slice(); writeParam(d, p, 2); await a.send(p.send(2, ctx, d)); await S.actions[0].run(a);
  const t = await S.fetch(a); assert.deepEqual([...t.slice(T.USER, T.USER + 176)], [...t.slice(T.CURRENT, T.USER)]); assert.deepEqual([...g.ctx.data.tone.slice(T.CURRENT, T.USER + 176)], [...t.slice(T.CURRENT, T.USER + 176)]); g.destroy();
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  const d = T.demo(2), c = S.toCommon(d); same(S.fromCommon(c, S.init()).data, d); assert.equal(c.osc[0].wave, 'rom:Metallic SB');
  delete c.extra; assert.equal(T.get(S.fromCommon(c, S.init()).data, 'piano'), 27);
  const x = S.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Upright Piano' }, { wave: 'saw' }], filter: { cutoff: 0.4 }, amp: { env: { release: 0.3 } }, effects: { reverb: { type: 'Hall', level: 0.5 } } }, S.init());
  assert.deepEqual([S.name(x.data), T.get(x.data, 'piano'), T.get(x.data, 'hammer'), T.get(x.data, 'damping')], ['Stage', 12, -30, 30]); assert.ok(x.report.dropped.includes('Effect Hall'));
  assert.ok(sx.objects[0].fromCommon(S.toCommon(d), sx.objects[0].init()).data); for (const y of [c, sx.objects[0].toCommon(sx.objects[0].init()), { kind: 'patch', osc: [] }]) { const z = S.fromCommon(y, S.init()).data; for (const p of S.params) assert.ok(fits(p, z), p.key); }
});
