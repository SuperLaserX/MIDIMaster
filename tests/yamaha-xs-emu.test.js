// MOX6 and the units after it: the editors against the units' own operating systems in the project's emulator (tools/yamaha/mox_emu.mjs with the
// images in re/; skipped without them). The wave ROM is not there: messages and memories only. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/mox_emu.mjs', import.meta.url), emu = existsSync(TOOL) ? await import(TOOL.href) : null;
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
/** Bytes that are not the editor's: the device number and the bulk protection (set on the unit), and in a stored sound what a new effect type put where it has no setting. */
const LOOSE = /^003000\./, STORED = /^[34][06]0[12]00\.0\+17 /;
const UNITS = [['mox6', 'yamaha-mox6', 'MOX', ['voice', 'drum', 'performance', 'mixing', 'master', 'remote', 'system']], ['moxf6', 'yamaha-moxf6', 'MOXF', ['voice', 'drum', 'performance', 'mixing', 'master', 'remote', 'system']], ['mx49', 'yamaha-mx49', 'MX', ['voice', 'drum', 'performance', 'remote', 'system']]];
let seed = 5;
const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const skip = (unit, name) => ({ skip: emu?.available(unit) ? false : `no ${name} image or emulator here` });

for (const [unit, id, name, keys] of UNITS) for (const key of keys) {
  test(`${name} OS: ${key}: the whole object, effect types, single changes and a memory come back as they were sent`, skip(unit, name), async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default, F = def.format, o = def.objects.find((x) => x.key === key), E = await emu.mox(key, unit);
    ctx.channel = unit === 'mx49' && key === 'drum' ? 9 : 0; // part 10 plays the drums
    const send = (out, pause = 60) => { for (const m of list(out)) E.send([m], def.gapAfter(m, ctx) || 0); E.wait(pause); };
    const request = async (b, { match, collect, complete }) => {
      const messages = E.ask(Array.from(b)).map((x) => Uint8Array.from(x)).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
      if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
      return complete ? { messages } : messages[0];
    };
    const api = { ctx, g: { client: { request } }, send }, at = (i) => { const b = F.KIND[key].blocks.find((q) => i >= q.at && i < q.at + q.len); return `${b.base}.${b.i}+${(i - b.at).toString(16)}`; };
    const differ = (a, b, loose = LOOSE) => Array.from(a).flatMap((v, i) => (v === b[i] ? [] : [`${at(i)} ${v} ${b[i]}`])).filter((t) => !loose.test(t) && !LOOSE.test(t));
    const d = o.init();
    if (key === 'system') { const i = o.params.find((p) => p.label === 'MIDI connection').offset; d[i] = (await o.fetch(api))[i]; }
    send(o.sendAll.build(d, ctx), 500);
    assert.deepEqual(differ(d, await o.fetch(api)), []);
    let n = 0;
    const put = (p, x, pause) => { if (readParam(d, p) === x) return; writeShown(d, p, x, ctx); send(o.sendParam(p, x, d, { channel: ctx.channel }), pause); n++; }, shown = (p) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
    for (const p of o.params.filter((q) => q.effectType)) if (!shown(p).hidden) put(p, p.options[random(p.options.length)][0], 100);
    for (const p of o.params.filter((q) => !q.loads && !q.effectType && q.label !== 'MIDI connection').filter((_, i, all) => i % Math.min(13, Math.ceil(all.length / 12)) === 1)) {
      const v = shown(p);
      if (v.hidden) continue;
      const { min, max } = paramRange(v);
      put(p, v.options ? v.options[random(v.options.length)][0] : min + random(max - min + 1), 5);
    }
    assert.ok(n >= (key === 'remote' ? 1 : key === 'master' || key === 'system' ? 5 : 30), String(n));
    E.wait(300);
    const now = await o.fetch(api);
    assert.deepEqual(differ(d, now), []);
    if (!o.slots) return;
    for (const bank of o.slots.banks.map(([b]) => b).filter((b) => o.slots.writable(b))) {
      const named = o.setName(Uint8Array.from(now), `Slot test ${bank}`), slot = o.slots.count(bank) - 1;
      send(o.slots.store(bank, slot, ctx, named), 1500);
      assert.deepEqual(differ(named, await o.slots.fetch(api, bank, slot), STORED), []);
    }
  });
}

for (const [unit, id, name] of UNITS) {
  test(`${name} OS: a change, a whole object and a request with a fault in the header, the address or the sum do nothing; a set device number is the only one`, skip(unit, name), async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default, F = def.format, o = def.objects.find((x) => x.key === 'voice'), E = await emu.mox('voice', unit);
    ctx.channel = 0;
    const p = o.params.find((q) => q.label === 'Volume' && q.block.base === '400000'), ask = F.ask(ctx, [0x0e, ...F.KIND.voice.header]), whole = () => E.ask(ask).flat(), volume = () => F.objectsIn(E.ask(ask).map((x) => Uint8Array.from(x)))[0].data[p.offset];
    const change = (v, c = ctx) => { const d = o.init(); d[p.offset] = v; return F.sendParam(p, v, d, c); }, send = (d) => { for (const m of list(o.sendAll.build(d, ctx))) E.send([m], def.gapAfter(m, ctx) || 0); E.wait(400); };
    /** [what, message]: maker, group, model, kind of message (4n is a change too). */
    const faults = (m) => [['maker', 1, 0x41], ['group', 3, 0x7e], ['model', 2 + F.model.length, m[2 + F.model.length] ^ 1], ...(F.sub?.length ? [['product', 3 + F.model.length, 1]] : []), ['kind', 2, 0x50]].map(([what, i, v]) => [what, m.map((x, k) => (k === i ? v : x))]);
    send(o.init()); E.send([change(77)], 150);
    assert.equal(volume(), 77, 'the right change is taken');
    const right = whole();
    faults(change(0)).forEach(([, m], i) => E.send([[...m.slice(0, -2), 30 + i, 0xf7]], 100)); // (the volume tells which was taken)
    for (const a of [[0x7a, 0, 0], [0x40, 0x7f, 0], [0x41, 0x20, 0x7f]]) E.send([F.change(ctx, a, [33])], 100);
    assert.deepEqual(whole(), right, 'changes with a fault');
    for (const [what, m] of faults(Array.from(ask))) assert.deepEqual(E.ask(m), [], `request, another ${what}`);
    assert.deepEqual(E.ask(F.ask(ctx, [0x0e, 0x7e, 0])), [], 'a request for what it does not have');
    const d = o.init(); d[p.offset] = 20; const l = list(o.sendAll.build(d, ctx)).map((x) => Array.from(x)), at = l.findIndex((x) => F.parseBulk(Uint8Array.from(x))?.addr.join() === p.block.addr.join());
    const bad = l[at].slice(); bad[bad.length - 2] ^= 1;
    for (const m of [bad, ...faults(l[at]).map(([, x]) => x)]) { for (const [i, x] of l.entries()) E.send([i === at ? m : x], 0); E.wait(300); }
    assert.notEqual(volume(), 20, 'blocks with a fault');
    send(d); assert.equal(volume(), 20, 'the right object is taken');
    E.setDevice(4);
    for (const n of [3, 5]) { E.send([change(55, { deviceId: n })], 100); assert.deepEqual(E.ask(F.ask({ deviceId: n }, [0, 0, 0])), []); }
    E.setDevice(16); assert.equal(volume(), 20); E.setDevice(4); E.send([change(56, { deviceId: 4 })], 100); assert.equal(E.ask(F.ask({ deviceId: 4 }, [0, 0, 0])).length, 1); E.setDevice(16); assert.equal(volume(), 56);
  });
}
