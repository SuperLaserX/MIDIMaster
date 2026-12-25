// Roland SC-8850: the settings its manual does not name (roland-sc8850-hidden.js), against the demo unit and the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dt1, rq1 } from '../js/core/midi/roland.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import def, { SC } from '../js/devices/defs/roland-sc8850.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), o = def.objects.find((x) => x.key === 'gsHidden'), parts = def.objects.find((x) => x.key === 'gsParts');
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]), param = (sec, label) => o.params.find((p) => p.section === sec && p.label === label);
const apiOf = (answer) => { let hear = () => {}; return { ctx, g: { objectData: {}, loadedKeys: new Set(['gsHidden']), client: new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); setImmediate(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 }) } }; };
const partTone = (m, b) => SC.PARTS.find((p) => p.module === m && p.block === b && p.label === 'Tone');

test('what the unit does not send back stays as sent, until a tone or a reset', async () => {
  const sim = def.simulate(), api = apiOf((b) => sim.handle(b)), send = (m) => list(m).forEach((x) => sim.handle(u8(x))), d = await o.fetch(api);
  assert.deepEqual(d, o.init());
  const edit = (sec, label, v) => { const p = param(sec, label); send(o.sendParam(p, v, d, ctx)); writeParam(d, p, v); assert.deepEqual(sim.hidden, d, label); };
  edit('a1', 'Mute', 1); edit('a1', 'Note delay', 100); edit('a1', 'Cutoff Freq', 20); edit('b3', 'More note delay', 90); edit('b3', 'Mute', 1); edit('b3', 'Mute', 0);
  assert.deepEqual([d[param('a1', 'Mute').offset], d[param('b3', 'Mute').offset]], [0, 127]);
  sim.hidden[param('a0', 'Note delay').offset] = 80; // changed by somebody else: this one is read
  d[param('a0', 'Note delay').offset] = 80;
  assert.deepEqual(await o.fetch(api), d);
  const p = partTone(0, 1);
  send(parts.sendParam(p, 5, parts.init(), ctx));
  const after = await o.fetch(api);
  assert.deepEqual(after, sim.hidden);
  assert.deepEqual([readParam(after, param('a1', 'Cutoff Freq')), readParam(after, param('a1', 'Mute')), readParam(after, param('b3', 'More note delay'))], [64, 1, 90]);
  for (const m of o.sendAll.build(d, ctx)) send(m);
  assert.deepEqual(sim.hidden, d);
  assert.deepEqual(o.fromSyx(o.sendAll.build(d, ctx).map(u8)), d);
  assert.ok(o.sendAll.build(d, ctx).every((m) => def.recognise(u8(m)) && def.isOwn(u8(m)) && def.describe(u8(m))));
  await parts.actions.find((a) => a.label === 'GS reset').run({ ...api, send, confirm: async () => true, toast() {} });
  assert.deepEqual([await o.fetch(api), sim.hidden, api.g.loadedKeys.has('gsHidden')], [o.init(), o.init(), false]);
  assert.deepEqual([64, 65, 100, 127].map((v) => formatParam(param('a1', 'Note delay'), v)), ['Off', '+1 (5 ms)', '+36 (555 ms)', '+63 (1.9 s)']);
});

const TOOL = new URL('../tools/roland/sc8850/machine.mjs', import.meta.url), HERE = ['R01783490', 'R01678145', 'R01561945'].every((n) => existsSync(new URL(`../re/roland/sc8850/${n}.bin`, import.meta.url)));
const opts = existsSync(TOOL) && HERE ? {} : { skip: 'the SC-8850 images or tools/ are not here' };
const AT = 0x3ba10, RAM = [0x7b, 0x77, 0x7f, 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87];

test('the unit\'s own OS: every byte in its place, what sets them back, what is read', opts, async () => {
  const { SC8850 } = await import(TOOL), u = new SC8850(), sim = def.simulate(), ram = () => o.init().map((_v, i) => { const s = o.sections[Math.floor(i / 11)].key; return u.ram[AT + (s[0] === 'b' ? 0x4500 : 0) + parseInt(s[1], 16) * 0x450 + RAM[i % 11]]; });
  const send = (m, after = 25) => list(m).forEach((x) => { u.midi(Array.from(x), { after }); sim.handle(u8(x)); }), same = (what) => { u.ms(100); assert.deepEqual(ram(), sim.hidden, what); };
  const ask = (raw) => { u.out.length = 0; u.midi(Array.from(raw), { after: 120 }); return u.out.length ? [u8(u.out)] : []; };
  u.ms(4000);
  same('power on');
  const api = apiOf(ask), d = o.init();
  for (const p of o.params.filter((x) => ['a0', 'a1', 'b0', 'b7'].includes(x.section))) for (const v of p.options ? [1, 0] : [p.min, p.max, 77]) { send(o.sendParam(p, v, d, ctx)); writeParam(d, p, v); same(`${p.section} ${p.label} ${v}`); }
  d.forEach((_v, i) => { d[i] = i % 11 ? 64 + ((i * 7) % 60) : i & 1 ? 127 : 0; });
  for (const m of o.sendAll.build(d, ctx)) send(m, 40);
  same('all'); assert.deepEqual(ram(), d);
  assert.deepEqual(await o.fetch(api), d);
  for (const a of [[0x40, 0x41, 0x19], ...Array.from({ length: 9 }, (_, i) => [0x40, 0x41, 0x30 + i])]) assert.equal(ask(rq1([0x42], 0x10, a, 1)).length, 0);
  // a message without data, one with a wrong sum, one that is too long
  u.midi([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x41, 0x32, 0xf7], { after: 50 }); u.midi([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x41, 0x32, 50, 1, 0xf7], { after: 50 });
  assert.deepEqual(ram(), d);
  send(dt1([0x42], 0x10, [0x40, 0x41, 0x37], [70, 71, 72, 73])); same('past the last value');
  send(parts.sendParam(partTone(0, 1), 5, parts.init(), ctx)); same('a tone');
  send(parts.sendParam(partTone(1, 7), 9, parts.init(), ctx)); same('a tone of B');
  send(parts.sendParam(partTone(0, 0), 8, parts.init(), ctx)); same('a kit');
  { const mode = SC.PARTS.find((p) => p.module === 0 && p.block === 2 && p.label === 'Part mode'), x = parts.init(); send(parts.sendParam(mode, 1, x, ctx)); same('a drum part'); writeParam(x, mode, 1); send(parts.sendParam(mode, 0, x, ctx)); same('a normal part again'); }
  for (const m of o.sendAll.build(d, ctx)) send(m, 40);
  for (const m of parts.sendAll.build(parts.init(), { ...ctx, loaded: new Set(), data: {} })) send(m, 40);
  same('the parts sent whole');
  for (const m of o.sendAll.build(d, ctx)) send(m, 40);
  send(SC.reset(ctx), 400); same('GS reset'); assert.deepEqual(ram(), o.init());
});

test('the unit\'s own OS: what a note sends to its sound chips', opts, async () => {
  const { SC8850 } = await import(TOOL);
  /** The registers of the sound chips after a note, and when its last values came. */
  const play = (edits, ms = 200) => {
    const u = new SC8850(); let n = 0, at = null;
    u.ms(4000); u.midi([0xc0, 80], { after: 200 });
    for (const [a, v] of edits) u.midi(dt1([0x42], 0x10, a, [v]), { after: 60 });
    u.ms(200);
    const io = u.ioW.bind(u), from = u.t;
    u.ioW = (a, v) => { if (((a >= 0xa00000 && a < 0xa04000) || (a >= 0xa80000 && a < 0xa84000)) && ++n === 1000) at = (u.t - from) / 28224; io(a, v); };
    u.midi([0x90, 60, 100], { after: ms });
    return { chips: Buffer.concat(u.xp.map((x) => Buffer.from(x))).toString('hex'), at };
  };
  const level = (r) => r.chips.slice(2 * (0x4000 + 0x1400), 2 * (0x4000 + 0x1404)), plain = play([]);
  assert.equal(level(play([[[0x40, 0x41, 0x19], 0]])), '00000000'); assert.notEqual(level(plain), '00000000'); // muted
  assert.equal(play([[[0x40, 0x41, 0x19], 1]]).chips, plain.chips); // any other value plays
  for (const i of [2, 3, 4]) { const user = play([[[0x40, 0x41, 0x30 + i], 40]]); assert.notEqual(user.chips, plain.chips); assert.equal(user.chips, play([[[0x40, 0x11, 0x30 + i], 40]]).chips); }
  assert.equal(play([[[0x40, 0x41, 0x32], 42], [[0x40, 0x11, 0x32], 42]]).chips, play([[[0x40, 0x11, 0x32], 20]]).chips); // they add up
  for (const [v, ms] of [[80, 145], [100, 555], [120, 1415]]) for (const a of [[0x40, 0x11, 0x38], [0x40, 0x41, 0x38]]) assert.ok(Math.abs(play([[a, v]], 1700).at - plain.at - ms) < 15, `${a} ${v}`);
  assert.equal(play([[[0x40, 0x11, 0x40], 80], [[0x40, 0x11, 0x60], 1]]).chips, play([[[0x40, 0x11, 0x40], 80]]).chips); // "fine scale tuning" does nothing here
});
