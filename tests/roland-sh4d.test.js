// Roland SH-4d (js/devices/defs/roland-sh4d.js): every controller of Roland's MIDI chart, both ways, the choice of tones, kits and patterns,
// the names of the panel controls. No unit and no operating system was at hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-sh4d.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { deviceFamily } from '../js/devices/families.js';

const [part, rhythm, pattern] = def.objects, { tones, kits, MODELS, NAMES } = def._test, ctx = { channel: 4 };
const by = (o) => (k) => o.params.find((p) => p.key === k), P = by(part), R = by(rhythm), get = (d, k) => readParam(d, P(k)), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const hear = (o, d, ...m) => m.reduce((x, raw) => o.receive(raw, x, ctx) ?? x, d);

test('every controller of the chart is on the page or has a name, out and back', () => {
  const sent = [1, 7, 10, 16, 18, 19, 20, 21, 28, 29, 31, 71, 72, 73, 74, 75, 77, 78, 79, 80, 81, 82, 83, 85, 86, 87, 88, 90], heard = [64, 65, 66, 84], used = [...part.byCc.keys()];
  for (const n of upTo(128)) assert.equal(def.describe([0xb0, n, 1]) !== null, sent.includes(n) || heard.includes(n), `controller ${n}`);
  assert.equal(new Set(used).size, 28);
  for (const [cc, p] of part.byCc) for (let v = 0; v <= p.max; v++) {
    const d = part.init(); writeParam(d, p, v); const [m] = part.sendParam(p, v, d, ctx); assert.deepEqual(m.slice(0, 2), [0xb4, cc]); assert.equal(readParam(part.receive(m, part.init(), ctx), p), v); assert.equal(part.receive([0xb5, m[1], m[2]], part.init(), ctx), null);
  }
});

test('tones: bank select and program change, both ways; the values start again and the model names the panel', () => {
  assert.equal(tones.length, 955 + 256); assert.equal(new Set(tones.map((t) => t.slice(1, 4).join())).size, tones.length);
  const tone = P('tone'), v = tones.findIndex((t) => t[0].startsWith('SH-4d 129:')), d = part.init();
  assert.deepEqual(part.sendParam(tone, v, d, ctx), [[0xb4, 0, 88], [0xb4, 32, 65], [0xc4, 0]]); assert.deepEqual(part.sendParam(tone, tones.length, d, ctx), []); assert.deepEqual(part.sendAll.build(d, ctx), []);
  let x = hear(part, d, [0xb4, 74, 90]); assert.equal(get(x, 'cutoff'), 90);
  x = hear(part, x, [0xb4, 0, 88], [0xb4, 32, 72], [0xc4, 4]); assert.match(tones[get(x, 'tone')][0], /^Cross FM 005: /); assert.equal(get(x, 'cutoff'), -1); assert.equal(formatParam(P('cutoff'), -1), 'As it is');
  assert.equal(P('timbre').dynamic(x).label, 'Ratio'); assert.equal(P('slider4').dynamic(x).label, 'Mod Depth'); assert.deepEqual(P('slider4').dynamic(d), {});
  assert.deepEqual(part.toSyx(hear(part, x, [0xb4, 90, 12]), ctx), [[0xb4, 0, 88], [0xb4, 32, 72], [0xc4, 4], [0xb4, 90, 12]]);
  assert.equal(part.receive([0xc4, 127], x, ctx), null, 'no such tone'); const y = Uint8Array.from(x); writeParam(y, P('drive'), 5); writeParam(y, tone, 0); tone.after(y); assert.deepEqual([get(y, 'drive'), get(y, 'model')], [-1, 0]);
  for (const [name, f] of Object.entries(MODELS)) { assert.equal(f.length, 6, name); for (const [label, help] of f) assert.ok(label.length < 20 && help.endsWith('.')); } assert.ok(tones.every((t) => t[4] <= NAMES.length));
});

test('rhythm kits, notes and patterns on their own channels', async () => {
  const d = rhythm.init(), kit = R('kit'); assert.equal(kits.length, 49 + 128); assert.deepEqual(rhythm.sendParam(kit, 1, d, ctx), [[0xb9, 0, 86], [0xb9, 32, 64], [0xc9, 1]]); assert.deepEqual(rhythm.sendParam(kit, 49, d, ctx), [[0xb9, 0, 86], [0xb9, 32, 0], [0xc9, 0]]);
  assert.equal(readParam(hear(rhythm, d, [0xb9, 0, 86], [0xb9, 32, 64], [0xc9, 48]), kit), 48); assert.equal(rhythm.receive([0xb4, 0, 86], d, ctx), null); assert.equal(readParam(hear(rhythm, d, [0x99, 40, 9]), R('note')), 40);
  const sent = []; await rhythm.actions[0].run({ data: d, send: (m) => { sent.push(m); } }); assert.deepEqual(sent, [[0x99, 36, 100], [0x89, 36, 64]]);
  const [, p] = pattern.params, x = pattern.init(); assert.deepEqual(pattern.sendParam(p, 127, x), [[0xbf, 0, 85], [0xbf, 32, 0], [0xcf, 127]]); assert.equal(readParam(pattern.receive([0xcf, 16], x), p), 16); assert.match(p.options[17][1], /^02-01/); assert.equal(p.options[128][1], '08-16');
});

test('cards, help texts, the kept sound, the family; no System Exclusive', () => {
  for (const o of def.objects) { const cards = new Set(o.layout.map((c) => c.group)); for (const p of o.params) { assert.ok(cards.has(p.group), p.key); assert.ok(p.help); } for (const c of o.layout) for (const r of c.rows ?? []) for (const k of r.keys) assert.equal(by(o)(k)?.group, c.group, k); }
  const d = part.nameField.set(hear(part, part.init(), [0xb4, 0, 88], [0xb4, 32, 64], [0xc4, 0], [0xb4, 74, 60]), 'My tone'), { data, report } = part.fromCommon(part.toCommon(d)); assert.deepEqual(data, d); assert.equal(report.dropped.length, 0); assert.ok(part.fromCommon({ osc: [] }).report.dropped.length);
  const sim = def.simulate({ channel: 4 }); for (const m of part.toSyx(d, ctx)) { assert.notEqual(m[0], 0xf0); assert.equal(sim.handle(m), null); }
  assert.equal(deviceFamily({ id: 'roland-sh4d', maker: 'Roland', model: 'SH-4d', type: 'syn' }), 'va');
});
