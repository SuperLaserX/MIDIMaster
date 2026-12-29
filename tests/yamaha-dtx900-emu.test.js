// Yamaha DTX900: the editor against the unit's own operating system 1.10 in the project's emulator (tools/yamaha/dtx900_emu.mjs with the images in re/;
// skipped without them). The wave ROM and the preset kits are not there: messages and memories only. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test } from '../js/devices/defs/yamaha-dtx900.js';
import { F, keyAt, keysOf } from '../js/devices/defs/yamaha-dtx900-params.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/dtx900_emu.mjs', import.meta.url), emu = existsSync(TOOL) ? await import(TOOL.href) : null, skip = { skip: emu?.available() ? false : 'no DTX900 image or emulator here' };
const ctx = { deviceId: 0, channel: 9, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
let seed = 5;
const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const session = async () => {
  const E = await emu.dtx900(), send = (out, pause = 60) => { for (const m of list(out)) E.send([m], def.gapAfter(m, ctx) || 1); E.wait(pause); };
  const request = async (b, { match }) => { const [r] = E.ask(Array.from(b), 1500, (x) => match(null, Uint8Array.from(x))).map((x) => Uint8Array.from(x)); if (!r) throw new Error('no reply'); return { raw: r }; };
  return { E, send, api: { ctx, send: async (m) => send(m), g: { client: { request } } } };
};
const differ = (key, a, b) => Array.from(a).flatMap((v, i) => { if (v === b[i]) return []; const q = F.KIND[key].blocks.find((x) => i >= x.at && i < x.at + x.len); return [`${q.base}.${q.i}+${(i - q.at).toString(16)} ${v} ${b[i]}`]; });
/** What the unit sets itself: a value of the first chorus type that the type does not have; the inputs a pad listens to (a mask, from its setting From). */
const LOOSE = /^(143000\.0\+17|210000\.\d+\+1[567]) /;

for (const key of Object.keys(F.KIND)) {
  test(`DTX900 OS: ${key}: the whole object, effect types and single changes come back as they were sent`, skip, async () => {
    const o = def.objects.find((x) => x.key === key), { send, api, E } = await session(), d = await o.fetch(api), shown = (p) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), first = Uint8Array.from(d);
    const FIXED = /^(MIDI IN\/OUT|DeviceNo\.|Merge)$/, params = o.params.filter((p) => !FIXED.test(p.label) && p.group !== 'Not on the display' && p.section !== 'hidden'); // the unit works out some of the hidden values itself
    // A whole object with other values everywhere.
    for (const p of params.filter((q) => !q.effectType && !q.loads && !q.events)) { const v = shown(p); if (v.hidden) continue; const { min, max } = paramRange(v); writeShown(d, p, v.options ? v.options[random(v.options.length)][0] : min + random(max - min + 1), ctx); }
    if (o.setName) o.setName(d, 'Emu 1');
    ctx.data.kept = key; send(o.sendAll.build(d, ctx), 300);
    assert.deepEqual(differ(key, d, await o.fetch(api)).filter((t) => !LOOSE.test(t)), []); assert.ok(differ(key, first, d).length > 30);
    // Every effect type once, then single changes one after the other.
    let n = 0;
    const put = (p, x, pause = 2) => { if (readParam(d, p) === x) return; writeShown(d, p, x, ctx); send(o.sendParam(p, x, d, { channel: 9, deviceId: 0 }), pause); n++; };
    for (const p of params.filter((q) => q.effectType)) for (let i = 0; i < 4; i++) put(p, p.options[random(p.options.length)][0], 60);
    const plain = params.filter((q) => !q.loads && !q.effectType);
    for (const p of plain.filter((_, i) => i % Math.max(1, Math.floor(plain.length / 150)) === 0)) { const v = shown(p); if (v.hidden || v.readOnly) continue; const { min, max } = paramRange(v); put(p, v.options ? v.options[random(v.options.length)][0] : min + random(max - min + 1)); }
    assert.ok(n >= 30, String(n)); E.wait(300);
    assert.deepEqual(differ(key, d, await o.fetch(api)).filter((t) => !LOOSE.test(t)), []);
  });
}

test('DTX900 OS: identity; a voice set changes the keys of its pad; an effect preset loads its values; a user kit is selected and read', skip, async () => {
  const { E, send, api } = await session(), kit = def.objects.find((o) => o.key === 'kit'), system = def.objects.find((o) => o.key === 'system');
  assert.deepEqual(E.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0], _test.IDENTITY);
  const d = await kit.fetch(api), set = kit.params.find((p) => p.key === 'i9_130000_01'), was = Uint8Array.from(d); writeShown(d, set, readParam(d, set) === 5 ? 6 : 5, ctx); send(kit.sendParam(set, 5, d, { channel: 9 }), 200);
  const now = await kit.fetch(api), keys = keysOf(d, 9); assert.ok(keys.some((k) => now[keyAt(k) + 2] !== was[keyAt(k) + 2])); assert.deepEqual(differ('kit', d, now).filter((t) => !new RegExp(`^100000\\.(${keys.join('|')})\\+[0-2] `).test(t)), []);
  const s = await system.fetch(api), type = system.params.find((p) => p.effectType === 'mef'), pre = system.params.find((p) => p.key === '002100_preset'); writeShown(s, type, type.options[1][0], ctx); send(system.sendParam(type, 0, s, { channel: 9 }), 100); writeShown(s, pre, 2, ctx); send(system.sendParam(pre, 2, s, { channel: 9 }), 200);
  const t = await system.fetch(api); assert.equal(readParam(t, pre), 2); assert.ok(differ('system', s, t).every((x) => x.startsWith('002100')) && differ('system', s, t).length > 0);
  const u = await kit.slots.fetch(api, 1, 3); assert.equal(u.length, F.KIND.kit.size);
});

test('DTX900 OS: messages with a fault in the header, the address or the sum do nothing; a request for another model gets no answer', skip, async () => {
  const { E, send, api } = await session(), kit = def.objects.find((o) => o.key === 'kit'), b = F.KIND.kit.by.get('16,5,0'), at = keyAt(5), block = async () => F.parseBulk((await api.g.client.request(F.ask(ctx, b.addr), { match: () => true })).raw).data, was = await block();
  const good = F.change(ctx, [0x10, 5, 3], [was[3] ^ 1]), bulk = F.bulk(ctx, b.addr, Uint8Array.from(was, (v, i) => (i === 3 ? v ^ 1 : v)));
  const wrong = [[1, 0x41], [3, 0x7e], [4, 9], [5, 0x50]].flatMap(([i, v]) => [good, bulk].map((m) => m.map((x, k) => (k === (m === bulk && i === 5 ? 7 : i) ? v : x)))); wrong.push(bulk.map((x, k) => (k === bulk.length - 2 ? x ^ 1 : x)));
  for (const m of wrong) { send(m, 40); assert.deepEqual(Array.from(await block()), Array.from(was), m.slice(0, 9).join(' ')); }
  for (const [i, v] of [[1, 0x41], [3, 0x7e], [4, 9], [5, 0x50]]) assert.deepEqual(E.ask(F.ask(ctx, b.addr).map((x, k) => (k === i ? v : x)), 150), []);
  send(good, 40); assert.equal((await block())[3], was[3] ^ 1); assert.ok(at > 0 && kit);
});
