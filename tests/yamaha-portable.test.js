import test from 'node:test';
import assert from 'node:assert/strict';
import * as BULK from '../js/devices/defs/yamaha-psr280-bulk.js';
import psr280, { _test as U280 } from '../js/devices/defs/yamaha-psr280.js';
import psr350, { _test as U350 } from '../js/devices/defs/yamaha-psr350.js';
import psr230, { _test as U230 } from '../js/devices/defs/yamaha-psr230.js';
import { _test as T } from '../js/devices/defs/yamaha-portable.js';
import { DANGER, SPECS, ask, panelSetup, _test as M } from '../js/devices/defs/yamaha-portable-read.js';

const ctx = { channel: 0 }, hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' '), param = (o, key) => o.params.find((p) => p.key === key), send = (o, key, v) => param(o, key).send(v, ctx).map(hex);
const UNITS = [['PSR-230', psr230, U230, 229, 8], ['PSR-280', psr280, U280, 246, 11], ['PSR-350', psr350, U350, 608, 15]];

for (const [name, def, U, count, per] of UNITS) {
  test(`${name}: its lists and pages`, () => {
    assert.equal(U.list.length, count); assert.equal(new Set(U.list.map(([v]) => v)).size, count); assert.ok(U.list.every(([, t]) => t.trim() && t.length < 32)); assert.equal(U.rows.length, 16 * per);
    assert.equal(def.objects.length, name === 'PSR-350' ? 3 : 2); assert.ok(U.list.some(([v]) => v === 0) && U.list.some(([v]) => v === 127 << 14)); for (const l of [T.REVERBS, T.CHORUSES, T.DSPS]) assert.equal(new Set(l.map(([v]) => v)).size, l.length);
  });
  test(`${name}: a change of each setting arrives in the demo unit`, () => {
    const sim = def.simulate(), u = sim.unit, put = (o, key, v) => { for (const m of param(o, key).send(v, ctx)) sim.handle(m); }, at = { volume: 7, expression: 11, pan: 10, reverb: 91, chorus: 93, dsp: 94, brightness: 74, resonance: 71, attack: 73, release: 72 };
    for (const r of U.rows) {
      const v = r.options ? r.options.at(-7 * (r.options.length > 7))[0] : (r.max ?? 127) - 3; put(U.channels, r.key, v); const p = u.parts[r.c];
      assert.equal(r.what === 'voice' ? p.voice : r.what === 'cc' ? p[at[r.key.replace(/\d+$/, '')]] : r.what === 'dry' ? p.dry : p.rpn[r.n], v, r.key);
    }
    for (const r of U.effectRows) { const v = r.options ? r.options.at(-1)[0] : 99; put(U.effects, r.key, v); assert.equal(u[r.key], v, r.key); }
  });
  test(`${name}: "GM on" leaves what the pages then show`, () => {
    const sim = def.simulate(); sim.unit.parts[2][7] = 3; let data = null; const sent = []; U.channels.actions[0].run({ send: (m) => { sent.push(m); sim.handle(m); }, setData: (d) => { data = d; } });
    assert.equal(hex(sent[0]), 'f0 7e 7f 09 01 f7'); assert.equal(param(U.channels, 'volume2').get(data), 100); assert.equal(sim.unit.parts[2][7], 100); assert.equal(param(U.channels, 'voice9').get(data), 127 << 14); assert.equal(param(U.channels, 'coarse5').get(data), 64);
  });
}

test('PSR-230: panel voices, General MIDI voices, its reverbs', () => {
  const ch = U230.channels, fx = U230.effects, d = ch.init(); assert.deepEqual(send(ch, 'voice3', (1 << 21) | 5), ['f0 43 76 1b 03 01 f7', 'c3 05']); assert.deepEqual(send(ch, 'voice3', 5), ['f0 43 76 1b 03 00 f7', 'b3 00 00', 'b3 20 00', 'c3 05']);
  assert.deepEqual(U230.list.slice(98, 102).map(([, t]) => t), ['Dark Moon', 'Drum Kit', 'GM Acoustic Grand Piano', 'GM Bright Acoustic Piano']); assert.deepEqual(send(fx, 'reverb', (5 << 7) | 1), ['f0 43 10 4c 02 01 00 05 01 f7']); assert.equal(param(ch, 'dsp0'), undefined);
  assert.equal(fx.receive(Uint8Array.of(0xf0, 0x43, 0x10, 0x4c, 2, 1, 0x40, 1, 0, 0xf7), fx.init(), ctx), null); assert.equal(psr230.skipOnSend([0xf0, 0x43, 0x73, 1, 0x14, 0xf7]), null); assert.equal(psr230.describe([0xf0, 0x43, 0x73, 1, 0x14, 0xf7]), 'Disk Orchestra on');
  param(ch, 'voice2').set(d, 7); param(ch, 'volume2').set(d, 9); let data; ch.actions[1].run({ data: d, send() {}, setData: (x) => { data = x; } }); assert.equal(param(ch, 'voice2').get(data), T.UNKNOWN); assert.equal(param(ch, 'volume2').get(data), 9);
});

test('PSR-280 / 350: the messages', () => {
  const [ch, fx] = [U280.channels, U280.effects];
  assert.deepEqual(send(ch, 'voice3', (112 << 7) | 5), ['b3 00 00', 'b3 20 70', 'c3 05']); assert.deepEqual(send(ch, 'dry3', 17), ['f0 43 10 4c 08 03 11 11 f7']); assert.deepEqual(send(ch, 'bend0', 12), ['b0 65 00', 'b0 64 00', 'b0 06 0c', 'b0 26 00', 'b0 65 7f', 'b0 64 7f']);
  assert.deepEqual(send(fx, 'reverb', (4 << 7) | 16), ['f0 43 10 4c 02 01 00 04 10 f7']); assert.deepEqual(send(fx, 'dsp', 74 << 7), ['f0 43 10 4c 02 01 40 4a 00 f7']); assert.deepEqual(send(fx, 'tuning', 133), ['f0 43 10 27 30 00 00 08 05 00 f7']); assert.deepEqual(send(fx, 'volume', 64), ['f0 7f 7f 04 01 00 40 f7']); assert.deepEqual(send(fx, 'volume', T.UNKNOWN), []);
  assert.equal(param(ch, 'brightness0'), undefined); assert.ok(param(U350.channels, 'brightness0')); assert.deepEqual(send(U350.channels, 'release4', 70), ['b4 48 46']);
});

test('PSR-280 / 350: the pages follow the unit and a reset', () => {
  const fx = U280.effects, got = (d, s) => fx.receive(Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16))), d, ctx); let d = got(fx.init(), 'f0 43 10 27 30 00 00 08 05 00 f7'); assert.equal(param(fx, 'tuning').get(d), 133); assert.equal(param(fx, 'tuning').format(133), '+5 cent');
  d = got(d, 'f0 43 13 4c 02 01 00 03 05 f7'); assert.equal(param(fx, 'reverb').get(d), 3 << 7); assert.equal(got(d, 'f0 43 10 4c 02 01 01 03 f7'), null); assert.equal(param(fx, 'reverb').get(got(d, 'f0 7e 7f 09 01 f7')), T.UNKNOWN);
  assert.equal(U280.channels.receive(Uint8Array.of(0xb0, 7, 5), U280.channels.init(), ctx), null); // its panel sounds, not the 16 channels
  assert.ok(psr280.skipOnSend([0xf0, 0x43, 0x73, 1, 6, 0, 9, 0xf7])); assert.equal(psr280.skipOnSend(T.GM_ON), null); assert.match(psr280.describe([0xf0, 0x43, 0x10, 0x4c, 2, 1, 0x20, 66, 17, 0xf7]), /Chorus: Chorus 1/);
});

// ------------------------------------------------------------------ reading (yamaha-portable-read.js)
const bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));
/** The api of a page whose questions a demo unit answers. */
const apiOf = (sim, obj, data = obj.init()) => ({ obj, data, request: async (m, match, get) => { const r = sim.handle(Uint8Array.from(m)).find((x) => match(x)); assert.ok(r, 'an answer'); return get(r); } });

test('PSR-280 / 350: the questions, and nothing else of that kind, may go out', () => {
  assert.equal(hex(ask('PSR-280', SPECS['PSR-280'].settings)), 'f0 43 73 6e 12 00 04 02 0d 05 00 00 00 04 02 0d 07 0c 07 00 00 f7'); assert.equal(hex(ask('PSR-350', [0x4222fe, 0x4222fe])), 'f0 43 73 01 0e 00 00 04 02 02 02 0f 0e 00 00 04 02 02 02 0f 0e f7');
  for (const [n, def] of [['PSR-280', psr280], ['PSR-350', psr350]]) for (const r of [SPECS[n].settings, ...SPECS[n].panel]) { assert.equal(def.neverSend(ask(n, r)), null); assert.ok(def.neverSend(ask(n, [r[0], r[1] + 1])), 'a longer range'); assert.ok(def.neverSend(ask(n, [r[0] + 256, r[1] + 256])), 'another place'); assert.ok(def.skipOnSend(ask(n, r)), 'not from a file'); }
  for (const def of [psr280, psr350]) for (const s of ['f0 43 73 01 60 00 f7', 'f0 43 73 01 06 00 09 f7', 'f0 43 73 01 0e f7', 'f0 43 73 6e 12 f7', 'f0 43 73 6e 06 09 f7', 'f0 43 73 73 06 f7', 'f0 43 73 01 14 f7', 'f0 43 73 01 18 f7', 'f0 43 10 47 00 00 00 f7']) { assert.ok(def.neverSend(bytes(s)), s); assert.ok(def.skipOnSend(bytes(s)), s); }
  for (const s of ['f0 43 73 57 00 00 00 00 6a f7', 'f0 43 73 01 11 03 61 01 f7', 'f0 43 73 01 11 00 59 02 f7']) assert.ok(psr350.neverSend(bytes(s)), s); for (const s of ['f0 43 73 57 00 00 00 00 69 f7', 'f0 43 73 01 11 08 61 01 f7']) { assert.equal(psr350.neverSend(bytes(s)), null); assert.ok(psr280.neverSend(bytes(s)), s); }
  assert.ok(psr230.neverSend(bytes('f0 43 73 01 18 f7'))); for (const s of ['f0 43 73 01 14 f7', 'f0 43 76 1b 03 01 f7', 'f0 7e 7f 09 01 f7']) assert.equal(psr230.neverSend(bytes(s)), null, s);
});
for (const [name, def, U] of [['PSR-280', psr280, U280], ['PSR-350', psr350, U350]]) test(`${name}: both pages come back from the demo unit as they were sent`, async () => {
  const sim = def.simulate(); for (const m of M.VOLUME.slice(1)) assert.ok(M.VOLUME.includes(m)); assert.equal(M.VOLUME.length, 128); assert.equal(M.SEND.length, 128);
  let k = 5; for (const obj of [U.channels, U.effects]) {
    const d = obj.init(); for (const p of obj.params) { const r = obj._rows.find((x) => x.key === p.key), v = r.options ? r.options[(k += 7) % r.options.length][0] : p.min + ((k += 11) % (p.max - p.min + 1)); d[p.offset] = 1; p.set(d, v); }
    for (const m of obj.sendAll.build(d, ctx)) sim.handle(Uint8Array.from(m)); assert.deepEqual(await obj.fetch(apiOf(sim, obj, d)), d, obj.key);
    const blind = await obj.fetch(apiOf(sim, obj)); for (const p of obj.params) { const a = p.get(blind), b = p.get(d); assert.ok(a === b || (!p.options && Math.abs(a - b) <= 4), `${p.key} ${a} ${b}`); }
  }
  sim.unit.parts[2].voice = 0x3ffff; assert.equal(param(U.channels, 'voice2').get(await U.channels.fetch(apiOf(sim, U.channels))), T.UNKNOWN, 'a sound that is not in the list');
});
test('PSR-350: the page Panel, with and without the setting at switch-on', async () => {
  const panel = psr350.objects[2], sim = psr350.simulate(), u = sim.unit, P = (k) => ((p) => ({ get: (x) => x[p.offset], set: (x, v) => { x[p.offset] = v; }, ...p }))(param(panel, k)), d = panel.init(), put = (k, v) => { const p = P(k); p.set(d, v); const m = p.send(v, ctx, d); if (m.length) sim.handle(Uint8Array.from(m)); return hex(m); }, note = panel.groupInfo['Switch-on setting'].note;
  assert.equal(P('style').options.length, 106); assert.deepEqual([P('style').options[0][1], P('style').options[105][1]], ['1 8Beat 1', '106 JazzWltz']); assert.deepEqual(P('style').dynamic(d), { hidden: true }, 'off until the unit is read'); assert.equal(put('style', 3), '');
  d.set(await panel.fetch(apiOf(sim, panel, d))); assert.deepEqual(P('style').dynamic(d), {}); assert.doesNotMatch(note(d), /Not available/);
  assert.equal(put('style', 95), 'f0 43 73 57 00 00 00 00 5f f7'); assert.equal(put('section', 0x18), 'f0 43 7e 00 18 7f f7'); assert.equal(put('volume', 37), 'f0 43 73 01 11 00 19 25 f7'); assert.equal(put('part2', 0), 'f0 43 73 01 11 0a 61 01 f7'); assert.equal(put('part0', 1), 'f0 43 73 01 11 08 61 00 f7');
  assert.deepEqual([u.style, u.accVolume, u.mute], [95, 37, 0xfb]); assert.deepEqual(await panel.fetch(apiOf(sim, panel)), d); assert.equal(psr350.describe(bytes('f0 43 73 57 00 00 00 00 5f f7')), 'PSR-350 Style: 96 GtrWaltz');
  u.gate = 0; const none = await panel.fetch(apiOf(sim, panel, d)); for (const p of panel.params.slice(1)) { assert.deepEqual(p.dynamic(none), { hidden: true }); assert.deepEqual(p.send(1, ctx, none), []); }
  assert.equal(P('gate').options.find(([v]) => v === P('gate').get(none))[1], 'Not available'); assert.ok(note(none).startsWith('Not available') && note(none).endsWith(DANGER)); for (const x of panelSetup) assert.ok(psr350.unitSetup.includes(x)); assert.equal(psr280.objects.length, 2);
});

test('PSR-350: the chord and the accompaniment switch; a root that would be a raw command stays here', async () => {
  const panel = psr350.objects[2], sim = psr350.simulate(), P = (k) => ((p) => ({ get: (x) => x[p.offset], set: (x, v) => { x[p.offset] = v; }, ...p }))(param(panel, k)); let d = panel.init();
  const put = (k, v) => { const p = P(k); p.set(d, v); const m = p.send(v, ctx, d); if (m.length) sim.handle(Uint8Array.from(m)); return hex(m); }, read = async () => { d = await panel.fetch(apiOf(sim, panel)); return ['acmp', 'root', 'type', 'bass'].map((k) => P(k).get(d)); };
  assert.equal(put('acmp', 0x7f), '', 'not before the unit was read'); assert.deepEqual(await read(), [0, 12, 0, 12]); assert.deepEqual(P('root').dynamic(d), { hidden: true }); assert.equal(put('root', 3), '');
  await read(); assert.equal(put('acmp', 0x7f), 'f0 43 7e 02 31 00 7f 7f f7'); assert.deepEqual(P('root').dynamic(d), {}); assert.equal(put('root', 2), 'f0 43 7e 02 02 00 02 7f f7'); assert.equal(put('type', 8), 'f0 43 7e 02 02 08 02 7f f7'); assert.equal(put('bass', 9), 'f0 43 7e 02 02 08 09 7f f7'); assert.deepEqual(await read(), [0x7f, 2, 8, 9]);
  assert.equal(put('root', 12), 'f0 43 7e 02 00 22 00 7f f7'); assert.deepEqual(await read(), [0x7f, 12, 0, 12]); put('root', 5); assert.equal(put('acmp', 0), 'f0 43 7e 02 31 00 00 7f f7'); assert.equal(P('root').get(d), 12); assert.deepEqual(await read(), [0, 12, 0, 12]);
  for (const s of ['f0 43 7e 02 31 01 7f 7f f7', 'f0 43 7e 02 10 00 05 7f f7', 'f0 43 7e 02 51 04 00 7f f7', 'f0 43 7e 02 02 2b 02 7f f7', 'f0 43 7e 02 02 08 0c 7f f7']) { assert.ok(psr350.neverSend(bytes(s)), s); assert.ok(psr350.skipOnSend(bytes(s)), s); }
  assert.equal(psr350.describe(bytes('f0 43 7e 02 02 08 09 7f f7')), 'PSR-350 Chord: D min / A'); assert.match(psr350.describe(bytes('f0 43 7e 02 31 00 00 7f f7')), /Accompaniment: off/); assert.equal(psr350.panelDump, undefined);
});

test('PSR-280: the Bulk Dump is kept, split, and sent back only whole', () => {
  const dump = BULK.build((kind, i) => (kind * 31 + i * 7) & 255), songs = dump.slice(0, 39), regs = dump.slice(39), cut = [...songs.slice(0, 20), ...songs.slice(21)], last = (l) => l.at(-1);
  assert.equal(dump.length, 41); assert.deepEqual([dump[0].length, dump[37].length, dump[38].length, dump[39].length], [2063, 751, 14, 319]); assert.equal(hex(dump[0].slice(0, 13)), 'f0 43 73 6e 06 0a 10 00 10 00 00 00 00'); assert.equal(hex(dump[37].slice(0, 13)), 'f0 43 73 6e 06 0a 05 60 05 5b 04 50 00'); assert.equal(hex(last(dump)), 'f0 43 73 6e 06 09 00 01 00 01 7f 7f 7f f7');
  assert.ok(psr280.panelDump.expect(dump)); for (const part of [songs, regs, cut, dump.slice(1), dump.slice(0, -1)]) assert.ok(!psr280.panelDump.expect(part));
  assert.deepEqual(psr280.libraryItems(dump).map((x) => [x.key, x.msgs.length]), [['songs', 39], ['registrations', 2]]);
  for (const m of dump) { assert.equal(psr280.skipOnSend(m), null); assert.ok(psr280.neverSend(m), 'not from the console'); } for (const at of [13, 500, 2060]) { const bad = Uint8Array.from(dump[4]); bad[at] ^= 1; assert.match(psr280.skipOnSend(bad), /damaged/); } assert.match(psr280.skipOnSend(dump[4].filter((_, i) => i !== 900)), /damaged/); const other = Uint8Array.from(dump[0]); other[3] = 0x73; assert.ok(psr280.skipOnSend(other), 'of a PSR-350');
  assert.deepEqual(psr280.tidySend(dump), dump); assert.deepEqual(psr280.tidySend([...regs, ...songs]), dump, 'the order of the unit'); assert.deepEqual(psr280.tidySend(cut), []); assert.deepEqual(psr280.tidySend([...cut, ...regs]), regs); assert.deepEqual(psr280.tidySend(songs.slice(0, -1)), []); assert.deepEqual(psr280.tidySend([songs[1], songs[0], ...songs.slice(2)]), []); assert.deepEqual(psr280.tidySend([T.GM_ON]), [T.GM_ON]);
  assert.match(psr280.sendQuestion(dump).text, /user songs and all registrations/); assert.match(psr280.sendQuestion(regs).text, /replaces all registrations/); assert.equal(psr280.sendQuestion([T.GM_ON]), null); assert.match(psr280.describe(dump[2]), /User songs: block 3 of 38/);
});
