// What every editor made with js/devices/defs/cc-unknown.js must do: "?" for unknown settings, nothing unknown is sent, both directions, exact translation.
import assert from 'node:assert/strict';
import { paramRange, readParam, writeParam, writeShown, formatParam, controlKind } from '../../js/core/model/memmap.js';
import { child, rng } from '../../js/devices/generic/generator.js';

let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
export const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };
export const param = (o, key) => o.params.find((p) => p.key === key);
/** The controllers of a table, in order; a controller that is used twice stands twice. */
export const ccs = (rows) => rows.flatMap((r) => (r.cc !== undefined ? [r.cc] : r.cc2)).sort((a, b) => a - b);

/** o: a page; ch: the channel its messages use; programs: a Program Change makes all settings unknown; ctx: of the editor. */
export function checkPage(o, { ctx = { channel: 4, settings: {} }, ch = ctx.channel, programs = true } = {}) {
  const d = o.init(), high = 0xb0 | ch;
  assert.match(o.note, /cannot be read: a setting shows "\?" until you set it here/); assert.deepEqual(o.sendAll.build(d, ctx), []); assert.equal(o.autoLoad, false);
  for (const p of o.params) {
    const v = { ...p, ...p.dynamic(d) }, now = readParam(d, v), low = paramRange(p).min;
    assert.equal(formatParam(v, now), '?', p.key); assert.equal(paramRange(v).min, now); assert.ok(now < low); assert.equal(p.send(now, ctx, d), null); if (p.options) { assert.equal(controlKind(v), 'select'); assert.equal(v.options[0][1], '?'); }
    assert.equal(writeShown(d, p, now, ctx), null, 'choosing ? changes nothing');
    const e = Uint8Array.from(d); assert.ok(writeShown(e, p, low, ctx)); const sent = p.send(low, ctx, e); assert.ok(sent.length > 0); assert.ok(sent.every((m) => m[0] === high && m[1] < 120 + 8 && m[2] < 128)); assert.deepEqual(o.sendAll.build(e, ctx), sent);
    const known = { ...p, ...p.dynamic(e) }; assert.notEqual(formatParam(known, readParam(e, p)), '?'); writeShown(e, p, now, ctx); assert.equal(readParam(e, p), low, 'a known setting stays known');
    if (p.format && p.parse) for (const x of [low, 1, 30, 64, 100, paramRange(p).max]) assert.equal(p.format(p.parse(p.format(x))), p.format(x), `${p.key} ${x}`);
  }
  for (let i = 0; i < 5; i++) { const f = fill(o); let b = o.init(); for (const m of o.sendAll.build(f, ctx)) b = o.receive(m, b, ctx) ?? b; assert.deepEqual(b, f); }
  const f = fill(o); assert.equal(o.receive([0xb0 | ((ch + 1) & 15), o.sendAll.build(f, ctx)[0][1], 1], f, ctx), null); assert.deepEqual(o.receive([0xc0 | ch, 3], f, ctx), programs ? o.init() : null);
  if (o.toCommon) { assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(f))), o.init()).data, f); const text = JSON.stringify(o.toCommon(o.init())); assert.equal(/null|NaN/.test(text), false, text); const y = o.fromCommon({ model: 1, kind: 'patch', name: 'x' }, o.init()); assert.equal(y.data.length, o.size); }
  if (o.generator) { const k = child(o, o.init(), o.init(), 'random', { rng: rng(3) }), g = k.data || k; for (const p of o.params) { const { min, max } = paramRange(p), v = readParam(g, p); if (p.generator === false) assert.ok(v < min, p.key); else assert.ok(v >= min && v <= max, p.key); } }
}
export function checkDemo(def) { const s = def.simulate(), m = [0xb0, 3, 1]; assert.deepEqual(s.handle(m), []); assert.equal(s.handle([0xf0, 0x43, 0xf7]), null); }
