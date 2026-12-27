// MO6, S90 ES, S90, Motif ES Rack and MOTIF-RACK: the editors against the units' own operating systems (1.02, 1.03, 1.04, 1.03, 1.02) in the project's emulator
// (tools/yamaha/motifes_emu.mjs with the images in re/; skipped without them). The wave ROM is not there: messages, memories and screens only. Not a
// check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/motifes_emu.mjs', import.meta.url), emu = existsSync(TOOL) ? await import(TOOL.href) : null, home = process.cwd();
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
/** Bytes the unit fills in its own way: those the chosen effect or equalizer type leaves unused, and what has no page. */
const LOOSE = /^(4[06]0[1-4]00\.0\+|3[06]0[1-4]00\.0\+|3[06]0000\.0\+10|4a0000\.\d+\+3|3[17]6000\.|420000\.\d+\+3|4[06]7000\.0\+34|3[06]0000\.0\+34) ?/;
const UNITS = [['mo6', 'yamaha-mo6', 'MO6', ['voice', 'performance', 'mixing', 'master', 'system']], ['s90es', 'yamaha-s90es', 'S90 ES', ['voice', 'performance', 'mixing', 'master', 'system']], ['s90', 'yamaha-s90', 'S90', ['voice', 'drum', 'performance', 'mixing', 'master', 'system']], ['mres', 'yamaha-motif-es-rack', 'Motif ES Rack', ['voice', 'drum', 'performance', 'mixing', 'system']], ['mrack', 'yamaha-motif-rack', 'MOTIF-RACK', ['voice', 'drum', 'mixing', 'system']]];
let seed = 5;
const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

/** The S90 and the Rack take 5 to 10 minutes for each of these: only with MOTIF_FULL=1, as their other objects than the voice. */
const slow = (unit) => (!process.env.MOTIF_FULL && ['s90', 'mres'].includes(unit) ? 'slow: set MOTIF_FULL=1' : false);

for (const [unit, id, name, keys] of UNITS) for (const key of keys) {
  test(`${name} OS: ${key}: the whole object, single changes and a memory come back as they were sent`, { skip: (key !== 'voice' && slow(unit)) || (emu?.available(unit) ? false : `no ${name} image or emulator here`) }, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default, F = def.format, o = def.objects.find((x) => x.key === key), E = await emu.motif(key, unit);
    process.chdir(home);
    const send = (out, pause = 60) => { for (const m of list(out)) E.send([m], def.gapAfter(m, ctx) || 0); E.m.ms(pause); };
    const request = async (b, { match, collect, complete }) => {
      const messages = E.ask(Array.from(b)).map((x) => Uint8Array.from(x)).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
      if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
      return complete ? { messages } : messages[0];
    };
    const api = { ctx, g: { client: { request } }, send }, at = (i) => { const b = F.KIND[key].blocks.find((q) => i >= q.at && i < q.at + q.len); return `${b.base}.${b.i}+${(i - b.at).toString(16)}`; };
    const differ = (a, b) => Array.from(a).flatMap((v, i) => (v === b[i] ? [] : [`${at(i)} ${v} ${b[i]}`])).filter((t) => unit === 's90' || !LOOSE.test(t));
    const d = o.init(), kit = /^mr/.test(unit) && key === 'drum';
    if (kit) E.send([[0xb0, 0, 63], [0xb0, 32, 40], [0xc0, 0]], 800); // it answers for a drum voice only while one plays
    send(o.sendAll.build(d, ctx), kit ? 6000 : 500);
    assert.deepEqual(differ(d, await o.fetch(api)), []);
    const some = o.params.filter((p) => !p.loads && !p.effectType && !p.label.startsWith('Program') && !/^(MIDI connection|Insertion slot)/.test(p.label) && !/_6[0-3]_b/.test(p.key) && !/^b\d_/.test(p.key)).filter((_, i) => i % 13 === 2);
    let n = 0;
    for (const p of some) {
      const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (v.hidden) continue;
      const { min, max } = paramRange(v), x = v.options ? v.options[random(v.options.length)][0] : min + random(max - min + 1);
      if (readParam(d, p) === x) continue;
      writeShown(d, p, x, ctx); send(o.sendParam(p, x, d, {}), 5); n++;
    }
    assert.ok(n >= (key === 'master' || key === 'system' ? 3 : 15), String(n));
    E.m.ms(300);
    const now = await o.fetch(api);
    assert.deepEqual(differ(d, now), []);
    if (!o.slots) return;
    const bank = o.slots.banks.find(([b]) => o.slots.writable(b))[0], named = o.setName(Uint8Array.from(now), 'Slot test'), slot = Math.min(21, o.slots.count(bank) - 1);
    send(o.slots.store(bank, slot, ctx, named), 500);
    const back = await o.slots.fetch(api, bank, slot), got = key === 'performance' ? differ(named, back).filter((t) => !t.startsWith('344000')) : differ(named, back);
    assert.deepEqual(got, []);
  });
}

for (const [unit, id, name] of [['motifes', 'yamaha-motif-es', 'Motif ES'], ...UNITS]) {
  test(`${name} OS: a change, a whole object and a request with a fault in the header, the address or the sum do nothing`, { skip: slow(unit) || (emu?.available(unit) ? false : `no ${name} image or emulator here`) }, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default, F = def.format, o = def.objects.find((x) => x.key === 'voice'), E = await emu.motif('voice', unit);
    process.chdir(home);
    const p = o.params.find((q) => q.label === 'Volume' && /^40/.test(q.block.base)), ask = F.ask(ctx, [0x0e, ...F.KIND.voice.header]), whole = () => E.ask(ask).flat();
    const change = (v) => { const d = o.init(); d[p.offset] = v; return Array.from(list(o.sendParam(p, v, d, {}))[0]); }, put = (m, wait = 150) => E.send([m], wait), base = o.init(), send = (d) => { for (const m of list(o.sendAll.build(d, ctx))) E.send([m], def.gapAfter(m, ctx) || 0); E.m.ms(400); };
    /** [what, message]: maker, device number (unless the unit is set to all), group, model, kind of message. */
    const faults = (m, all) => [['maker', 1, 0x41], ...(all ? [] : [['device number', 2, m[2] + 1]]), ...(F.model.length > 1 ? [['group', 3, 0x7e]] : []), ['model', 2 + F.model.length, m[2 + F.model.length] ^ 1], ['kind', 2, 0x40]].map(([what, i, v]) => [what, m.map((x, k) => (k === i ? v : x))]);
    const any = E.ask(Array.from(ask).map((v, i) => (i === 2 ? v + 1 : v))).length > 0; if (process.env.SHOW) console.log(name, 'takes every device number:', any);
    send(base); put(change(77)); const right = whole();
    assert.equal(F.objectsIn(E.ask(ask).map((x) => Uint8Array.from(x)))[0].data[p.offset], 77, 'the right change is taken');
    faults(change(0), any).forEach(([, m], i) => put([...m.slice(0, -2), 30 + i, 0xf7])); // (the volume tells which was taken)
    for (const a of [[0x7a, 0, 0], [0x40, 0x7f, 0], [0x41, 0x20, 0x7f]]) put(F.change(ctx, a, [33]));
    assert.deepEqual(whole(), right, 'changes with a fault');
    for (const [what, m] of faults(Array.from(ask), any)) assert.deepEqual(E.ask(m), [], `request, another ${what}`);
    assert.deepEqual(E.ask(F.ask(ctx, [0x0e, 0x7e, 0])), [], 'a request for what it does not have');
    const d = o.init(); d[p.offset] = 20; const l = list(o.sendAll.build(d, ctx)).map((x) => Array.from(x)), at = l.findIndex((x) => F.parseBulk(Uint8Array.from(x))?.addr.join() === p.block.addr.join());
    const bad = l[at].slice(); bad[bad.length - 2] ^= 1;
    for (const m of [bad, ...faults(l[at], any).map(([, x]) => x)]) { for (const [i, x] of l.entries()) E.send([i === at ? m : x], 0); E.m.ms(300); }
    assert.notEqual(F.objectsIn(E.ask(ask).map((x) => Uint8Array.from(x)))[0].data[p.offset], 20, 'blocks with a fault');
    send(d); assert.equal(F.objectsIn(E.ask(ask).map((x) => Uint8Array.from(x)))[0].data[p.offset], 20, 'the right object is taken');
  });
}

for (const [unit, id, name, keys] of [['mo6', 'yamaha-mo6', 'MO6', [22, 116, 102, 60, 0]], ['s90es', 'yamaha-s90es', 'S90 ES', [12, 95, 81, 60, 0]], ['s90', 'yamaha-s90', 'S90', [11, 95, 81, 60, 0]]]) {
  test(`${name} OS: with a device number set on its panel it answers and takes that one only`, { skip: slow(unit) || (emu?.available(unit) ? false : `no ${name} image or emulator here`) }, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default, F = def.format, E = await emu.motif('voice', unit), block = F.KIND.system.blocks[0].addr;
    process.chdir(home);
    for (const k of keys) { E.tap(k); E.m.ms(300); }
    assert.ok(E.screen().some((l) => /DeviceNo\. 16/.test(l)), E.screen().join('\n'));
    const tune = () => F.parseBulk(Uint8Array.from(E.ask(F.ask({ deviceId: 15 }, block))[0])).data[0], was = tune();
    for (const n of [0, 14]) { assert.deepEqual(E.ask(F.ask({ deviceId: n }, block)), []); E.send([F.change({ deviceId: n }, block, [was ^ 3])], 200); assert.equal(tune(), was); }
    E.send([F.change({ deviceId: 15 }, block, [was ^ 3])], 200); assert.equal(tune(), was ^ 3);
  });
}
