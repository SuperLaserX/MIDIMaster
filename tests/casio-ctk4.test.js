// Casio CTK-4000 and CTK-4200 families: messages, settings, the demo unit behind the app's own client, files, stored sets and the
// translator, against Casio's MIDI Implementations (docs/devices/casio-ctk-4000.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import a40 from '../js/devices/defs/casio-ctk-4000.js';
import a42 from '../js/devices/defs/casio-ctk-4200.js';
import * as P from '../js/devices/defs/casio-ctk4-params.js';
import { CMD } from '../js/devices/defs/casio-codec.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, parseParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { X, CAT } = P, BOTH = [a40, a42], obj = (def, k) => def.objects.find((o) => o.key === k), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), param = (def, o, group, label, section) => { const p = obj(def, o).params.find((q) => q.group === group && q.label === label && (!section || q.section === section)); assert.ok(p, `${o} ${group} ${label}`); return p; };
function demo(def) {
  const sim = def.simulate(), t = new Emitter(), log = []; let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), ctx = { channel: 0, names: {} }, send = (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); };
  return { state: sim.state, handle: sim.handle, log, send, done: async () => { await client.drain(); let t0; do { t0 = tail; await t0; await new Promise((r) => { setTimeout(r); }); } while (t0 !== tail); }, api: { g: { client, ctx, transport: t, demo: true }, ctx, send, toast: (m) => log.push(m) } };
}

test('CTK-4000: single settings as chapter 19 writes them', () => {
  const at = (def, group, label, v, section) => { const x = obj(def, 'mixer'), d = x.init(), p = param(def, 'mixer', group, label, section); writeParam(d, p, v); return hex(list(x.sendParam(p, v, d))[0]); };
  // act 02, cat 02, mem 00, pset 2 bytes, blk 3, prm 2, idx 2, len 2 (minus 1), data
  assert.equal(at(a40, 'Part', 'Volume', 100, 'p17'), 'f0 44 16 01 7f 02 02 00 00 00 11 00 00 6d 00 00 00 00 00 64 f7');
  assert.equal(at(a40, 'Part', 'Tone number', 700, 'p0'), 'f0 44 16 01 7f 02 02 00 00 00 00 00 00 6a 00 00 00 00 00 3c 05 f7');
  assert.equal(at(a40, 'Tuning', 'Tuning', 0), 'f0 44 16 01 7f 02 02 00 00 00 00 00 00 00 00 00 00 00 00 40 f7'); assert.equal(at(a42, 'Tuning', 'Tuning', 0), 'f0 44 16 01 7f 02 02 00 00 00 00 00 00 00 00 00 00 00 00 00 04 f7');
  assert.equal(at(a42, 'System effects', 'Reverb time', 0x78), 'f0 7f 7f 04 05 01 01 01 01 01 01 78 f7'); assert.equal(at(a42, 'System effects', 'Chorus', 4), 'f0 7f 7f 04 05 01 01 01 01 02 00 04 f7');
  assert.equal(hex(X.askParam({ cat: CAT.system, param: 0 }, 8)), 'f0 44 16 01 7f 01 00 00 00 00 00 00 00 00 00 00 00 07 00 f7'); assert.equal(hex(X.askBulk(CAT.instrument, 0, 0x17f)), 'f0 44 16 01 7f 05 0d 00 7f 02 f7');
  const s = obj(a40, 'scale'), d = s.init(); P.put(d, P.scale().runs[0], 1, 255); const [notes, mode] = s.slots.store(0, 3, {}, d); assert.equal(hex(notes), `f0 44 16 01 7f 02 12 00 06 00 00 00 00 00 00 00 00 0b 00 00 01 7f 01${' 00 01'.repeat(10)} f7`); assert.equal(hex(mode), 'f0 44 16 01 7f 02 12 00 06 00 00 00 00 01 00 00 00 00 00 00 f7');
});

test('CTK-4000: tables of chapter 33', () => {
  const fine = param(a40, 'mixer', 'Pitch', 'Fine tuning', 'p3'), t42 = param(a42, 'mixer', 'Tuning', 'Tuning'); assert.deepEqual([-64, 0, 63].map((v) => formatParam(fine, v)), ['-100 cents', '0 cents', '+99 cents']); assert.equal(formatParam(t42, -512), '-100 cents');
  // what a panel sends lands on the page; the pitches are those of table 33.4 of the CTK-4200
  const o = obj(a42, 'mixer'), hz = (msb, lsb) => { const d = o.receive(Uint8Array.from([0xf0, 0x7f, 0x7f, 4, 3, lsb, msb, 0xf7]), o.init()); return 440 * 2 ** (readParam(d, t42) / 512 / 12); };
  for (const [lsb, msb, want] of [[0x43, 0, 415.5], [0, 0x40, 440], [0x20, 0x40, 440.1], [0x40, 0x3f, 439.8], [0x54, 0x7e, 465.6]]) assert.ok(Math.abs(hz(msb, lsb) - want) < 0.08, `${want}: ${hz(msb, lsb)}`);
  const e = param(a40, 'scale', 'Notes', 'E'); assert.equal(formatParam(e, -20), '20 lower'); assert.deepEqual(['5', '-5', '+5', '5 lower', '5 higher', '0', '999'].map((t) => parseParam(e, t, 0)), [5, -5, 5, -5, 5, 0, 127]);
  const d = o.receive(Uint8Array.from([0xf0, 0x7f, 0x7f, 4, 5, 1, 1, 1, 1, 1, 1, 0x17, 0xf7]), o.init()); assert.equal(formatParam(param(a42, 'mixer', 'System effects', 'Reverb time'), readParam(d, param(a42, 'mixer', 'System effects', 'Reverb time'))), '1');
});

test('CTK-4000: every setting has its own place, a list value or a range, and a text', () => {
  for (const def of BOTH) for (const o of def.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`); assert.equal(init.length, o.size);
    for (const p of o.params) {
      const v = readParam(init, p), { min, max } = paramRange(p), what = `${o.key} ${p.key} ${p.group} ${p.label}`;
      assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${v} is no option`); assert.ok(!/undefined|NaN/.test(`${p.label} ${formatParam(p, v)}`), what);
      for (const x of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const d = Uint8Array.from(init); writeParam(d, p, x); assert.equal(readParam(d, p), x, `${what} = ${x}`); }
    }
  }
});

test('CTK-4000: reads and sends the mixer, stores and reads a scale', async () => {
  for (const def of BOTH) {
    const u = demo(def), o = obj(def, 'mixer'), d = await o.fetch(u.api); for (const [i, p] of o.params.entries()) { if (p.universal) continue; const r = paramRange(p); writeParam(d, p, p.options ? p.options[i % p.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1))); }
    u.send(o.sendAll.build(d)); await u.done(); same(await o.fetch(u.api), d); assert.equal(u.state.heard.length, 0, 'an effect nobody chose is not sent');
    const e = Uint8Array.from(d); writeParam(e, param(def, 'mixer', 'System effects', 'Chorus rate'), 30); u.send(o.sendAll.build(e)); await u.done(); assert.equal(u.state.heard.length, 1); u.api.data = e; same(await o.fetch(u.api), e, 'the effects stay as the page has them');
    const s = obj(def, 'scale'), x = await s.slots.fetch(u.api, 0, 2); assert.equal(readParam(x, param(def, 'scale', 'Notes', 'E')), -20); writeParam(x, param(def, 'scale', 'Notes', 'B'), -128); u.send(s.slots.store(0, 0, {}, x)); await u.done(); same(u.state.scales[0], x); same(await s.slots.fetch(u.api, 0, 0), x);
    assert.deepEqual(u.log.filter((m) => typeof m === 'string'), [], 'nothing was left out');
  }
});

test('CTK-4000: files hold whole pages; a scale asks before it goes to memory; delete commands stay', () => {
  for (const def of BOTH) {
    const all = def.objects.flatMap((o) => o.toSyx(o.init())); assert.deepEqual(def.libraryItems(all).map((x) => [x.object, x.label]), [['mixer', 'Mixer'], ['scale', 'User scale 1']]); assert.ok(all.every((m) => def.isOwn(m) && def.recognise(m) && !def.skipOnSend(m) && def.describe(m) && !/undefined/.test(def.describe(m))));
    for (const o of def.objects) same(o.fromSyx(all), o.init(), o.key); assert.equal(obj(def, 'mixer').fromSyx([all[0]]), null, 'one setting is no page');
    assert.match(def.sendQuestion(all).text, /This writes User scale 1 in the user memory/); assert.equal(def.sendQuestion(obj(def, 'mixer').toSyx(obj(def, 'mixer').init())), null);
    const del = X.setParam({ cat: CAT.system, param: 0x12 }, 0, 1); assert.ok(def.skipOnSend(del)); assert.match(def.describe(del), /DELETES/);
    const loud = obj(def, 'mixer').init(); loud[param(def, 'mixer', 'System effects', 'Reverb time').offset] = 24; same(obj(def, 'mixer').fromSyx(obj(def, 'mixer').toSyx(loud)), loud);
  }
});

test('CTK-4000: the stored memory goes both ways, packet by packet', async () => {
  const u = demo(a40), step = a40.fullDump.find((s) => s.label === 'Song 02'), got = []; u.api.g.transport.on('sysex', (r) => { if (step.accept(r)) got.push(r); });
  u.send(step.bytes()); await u.done(); assert.ok(step.expect(got)); assert.equal(got.length, 4); assert.equal(u.log.filter((m) => m[5] === 0x0a).length, 3, 'each packet is acknowledged'); same(got[1].slice(5, 15), [6, 0x20, 0, 1, 0, 1, 0, 0, 0, 1]); assert.equal(got[0].length, 15 + 192 + 2); assert.ok(got.every((m) => m.length <= 256));
  const [s] = X.sets(got); same(s.data, u.state.sets.get('32:1')); assert.equal(s.data.length, 299); assert.equal(a40.libraryItems(got)[0].label, 'Song 02'); const out = a40.tidySend(got); assert.match(a40.sendQuestion(out).text, /Song 02 in the user memory of the CTK-4000/);
  u.state.sets.set('32:1', new Uint8Array(2)); for (const m of out) { const w = a40.awaitOnSend(m), a = u.handle(m) ?? []; assert.equal(!!w, m[5] === 6); if (w) assert.ok(w.answer(a[0]) && w.ok(a[0])); } same(u.state.sets.get('32:1'), s.data);
  // the checksum makes the low seven bits of the sum zero (19.3.17); a damaged packet is asked for again and the good copy takes its place
  assert.equal(got[0].slice(15, -1).reduce((a, x) => a + x, 0) & 127, 0); const bad = Uint8Array.from(got[1]); bad[20] ^= 1; assert.equal(X.parse(a40.answer(bad)).cmd, CMD.error); assert.deepEqual(a40.tidySend([got[0], bad, got[2], got[3]]), []); same(X.sets([got[0], bad, got[1], got[2], got[3]])[0].data, s.data); assert.ok(!a40.awaitOnSend(bad).ok(u.handle(bad)[0]));
  assert.ok(step.end(X.control(CMD.reject, 32, 0, 1))); assert.ok(step.end(X.control(CMD.wait, 32, 0, 1))); assert.equal(new Set(a40.fullDump.map((x) => x.label)).size, a40.fullDump.length); assert.ok(a40.fullDump.some((x) => x.label === 'Wave of drum set 3, wave 8')); assert.equal(X.parse(a40.fullDump.find((x) => x.label === 'User scale 1').bytes()[0]).number, 3);
});

test('CTK-4000: the mixer comes back whole through the shared model, and other instruments fill the MIDI parts', () => {
  for (const def of BOTH) {
    const o = obj(def, 'mixer'), d = o.init(); for (const [i, p] of o.params.entries()) if (i % 3 === 0) { const r = paramRange(p); writeParam(d, p, p.options ? p.options.at(-1)[0] : r.max); }
    const c = JSON.parse(JSON.stringify(o.toCommon(d))); same(o.fromCommon(c, o.init()).data, d); delete c.extra; const { data, report } = o.fromCommon({ parts: [{ level: 1, pan: -1, transpose: 12, fine: 50 }] }, o.init()); assert.ok(report.mapped.length);
    const v = (g, l) => readParam(data, param(def, 'mixer', g, l, 'p16')); assert.deepEqual([v('Part', 'Volume'), v('Part', 'Pan'), v('Pitch', 'Coarse tuning'), v('Pitch', 'Fine tuning')], [127, -63, 12, 32]);
  }
});
