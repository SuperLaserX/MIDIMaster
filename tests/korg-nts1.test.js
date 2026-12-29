// Korg NTS-1: the editor against its demo unit. The unit's own program: korg-nts1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-nts1.js';
import * as D from '../js/devices/defs/korg-nts1-data.js';
import * as U from '../js/devices/defs/korg-nts1-units.js';
import { simulate, demoUnit } from '../js/devices/defs/korg-nts1-sim.js';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { isZip } from '../js/core/disk/zip.js';

const { sound } = T;
function connect(sim, channel = 0) {
  const settings = {}, sent = [], g = { channel, client: { request: async (q, o) => { sent.push(Uint8Array.from(q)); for (const r of (await sim.handle(Uint8Array.from(q))) ?? []) if (o.match(null, r)) return { raw: r }; throw new Error('no answer'); } }, host: { device: { value: settings, update: (x) => Object.assign(settings, x) } }, error: (e) => { throw e; } };
  return { g, sent, ctx: { channel, settings, names: {} } };
}
const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);

test('every setting reaches the demo unit, with and without user units', async () => {
  for (const channel of [0, 9]) {
    const sim = simulate({ channel }), { g, ctx } = connect(sim, channel); await U.readNames(g, channel);
    assert.deepEqual(Object.values(ctx.settings.logueUnits.osc).map((x) => [x.name, x.version, x.params.map((p) => p.name)]), [['Demo Waves', '1.0-0', ['Fold', 'Spread', 'Table']], ['Demo Strings', '1.0-0', ['Damping']]]);
    const d = D.initSound(); T.all(d, ctx).forEach((m) => sim.handle(m)); assert.deepEqual([...sim.state.sound], [...d]);
    for (const p of D.PARAMS) {
      const v = view(p, d, ctx), values = v.options ? v.options.map(([x]) => x) : D.upTo(128);
      for (const x of values) { if (v.hidden || v.readOnly) break; writeShown(d, p, x, ctx); const m = sound.sendParam(p, x, d, ctx); (Array.isArray(m[0]) ? m : [m]).forEach((y) => sim.handle(y)); assert.equal(sim.state.sound[p.offset], x, `${p.key} = ${x}`); assert.ok(String(formatParam(v, x)).length); }
    }
    assert.equal(d[D.AT.osc], D.OSCS.length + 2, 'the last oscillator of the list is the user unit in slot 3');
  }
});
test('a user unit that is not loaded is not chosen by accident', () => {
  const ctx = { channel: 0, settings: { logueUnits: { osc: { 3: { name: 'X' } }, mod: {}, delay: {}, reverb: {} } } }, p = D.PARAMS[D.AT.osc];
  assert.equal(D.toCC(p, D.OSCS.length + 1, ctx), null); assert.equal(D.fromCC(p, D.toCC(p, D.OSCS.length + 3, ctx), ctx), D.OSCS.length + 3);
  const d = D.initSound(); d[D.AT.osc] = D.OSCS.length + 1; assert.ok(!T.all(d, ctx).some((m) => m[1] === p.cc)); assert.ok(view(p, d, ctx).options.some(([, t]) => /not loaded/.test(t)));
});
test('a unit as a file and back, byte for byte; Korg\'s form without unit.bin too', async () => {
  const sim = simulate(), { g } = connect(sim);
  for (const [k, u] of sim.state.units) {
    const [m, s] = k.split('.').map(Number), read = await U.readUnit(g, 0, m, s); assert.deepEqual(read, Uint8Array.from(u)); assert.equal(U.refused(read, m), null);
    const f = U.fileOf(read); assert.ok(isZip(f.bytes) && /\.ntkdigunit$/.test(f.name)); assert.deepEqual(await U.unitOf(f.bytes), read);
    const dir = f.name.replace('.ntkdigunit', ''), text = new TextDecoder().decode(f.bytes), json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); const pack = () => zipBytes([{ name: `${dir}/manifest.json`, bytes: new TextEncoder().encode(JSON.stringify(json)) }, { name: `${dir}/payload.bin`, bytes: read.slice(0x400, -132) }]), korg = pack(); assert.deepEqual(await U.unitOf(korg), read);
    // one byte of the code changed: the check sum in the file says so; a platform that the NTS-1 does not take is refused
    const at = Buffer.from(korg).indexOf(Buffer.from(read.slice(0x400, -132))), bad = Uint8Array.from(korg); bad[at + 50] ^= 1; await assert.rejects(U.unitOf(bad), /damaged/);
    for (const [p, why] of [['x', /another unit/], ['nts1mkii', /another unit/], [undefined, /another unit/]]) { json.header.platform = p; await assert.rejects(U.unitOf(pack()), why); }
    // files for the prologue and the minilogue xd are taken, as from the library: the unit keeps the mark of its own platform
    for (const [p, mark] of [['prologue', 1], ['minilogue-xd', 2]]) { json.header.platform = p; const x = await U.unitOf(pack()), want = Uint8Array.from(read); want[1] = mark; assert.deepEqual(x, want); assert.equal(U.refused(x, m), null); }
  }
  assert.equal(await U.readUnit(g, 0, 4, 7), null); await assert.rejects(U.unitOf(new Uint8Array(100)), /Not a user unit file/);
});
test('a unit damaged on the way is not saved: two readings must be the same', async () => {
  let n = 0, every = true; const sim = simulate(), { g } = connect({ handle: (b) => sim.handle(b)?.map((r) => { const x = Uint8Array.from(r); if (x[6] === 0x4a && (++n === 1 || every)) x[200] ^= n; return x; }) });
  await assert.rejects(U.readUnit(g, 0, 4, 0), /did not arrive whole/); assert.equal(n, 3); n = 0; every = false; assert.deepEqual(await U.readUnit(g, 0, 4, 0), Uint8Array.from(sim.state.units.get('4.0')), 'damaged once: read again'); assert.equal(n, 3);
});
test('loading goes through the Load button only: no saved message, no other way', () => {
  const u = demoUnit(4, 'New');
  for (const fn of [0x4a, 0x1b, 0x1d, 0x1e, 0x40, 0x0e, 0x00, 0x7f]) assert.equal(typeof def.skipOnSend(U.message(0, fn, 4, 0)), 'string', fn.toString(16));
  assert.equal(typeof def.skipOnSend(U.loadMessage(0, 4, 0, u)), 'string'); assert.equal(typeof def.skipOnSend(Uint8Array.of(0xf0, 0x42, 0x30, 0, 1, 0x4b, 0x4a, 0xf7)), 'string');
  for (const fn of [0x17, 0x18, 0x19, 0x1a]) assert.equal(def.skipOnSend(U.message(3, fn, 4, 0)), null); assert.equal(def.skipOnSend(Uint8Array.of(0xb0, 43, 1)), null);
});
test('loading checks, keeps the old unit, asks, reads back and puts back', async () => {
  const sim = simulate(), { g, sent } = connect(sim), u = demoUnit(4, 'New', [['One', -100, 100, 1]], 300), kept = [], o = { keep: (x) => kept.push(x), ask: () => true }, writes = () => sent.filter((m) => m[6] === 0x4a).length;
  const bad = [[u.slice(0, 900), /too short/], [demoUnit(2, 'Echo'), /delays/], [u.slice(0, -133), /length/], [Uint8Array.from([...u, 0]), /length/], [u.map((b, i) => (i === u.length - 1 ? 1 : b)), /length/], [Object.assign(Uint8Array.from(u), { 3: 2 }), /newer/], [Object.assign(Uint8Array.from(u), { 1: 4 }), /not made/], [demoUnit(4, 'Big', [], 0x8c00), /too big/], [Object.assign(Uint8Array.from(u), { 36: 100, 37: 0 }), /range/],
    [demoUnit(4, 'Other letters').map((b, i) => (i === 0x401 ? 77 : b)), /not that of/], [Object.assign(Uint8Array.from(u), { 0x410: 0x30 }), /cannot run/], [Object.assign(Uint8Array.from(u), { 0x411: 2 }), /cannot run/], [Object.assign(Uint8Array.from(u), { 0x42b: 8 }), /cannot run/]];
  for (const [x, why] of bad) await assert.rejects(U.loadUnit(g, 0, 4, 0, x, o), why); assert.equal(sent.length, 0);
  assert.equal((await U.loadUnit(g, 0, 4, 0, u, { ...o, ask: () => false })).loaded, false); assert.equal(writes(), 0); assert.equal(kept.length, 1);
  const old = kept[0], r = await U.loadUnit(g, 0, 4, 0, u, o); assert.ok(r.loaded && writes() === 1); assert.deepEqual(sim.state.units.get('4.0'), u); assert.equal((await U.loadUnit(g, 0, 4, 9, u, o)).old, null);
  let once = true; const wrong = connect({ handle: (b) => { const a = sim.handle(b); if (b[6] === 0x4a && once) { once = false; sim.state.units.get('4.0')[1050] ^= 1; } return a; } });
  await assert.rejects(U.loadUnit(wrong.g, 0, 4, 0, old, o), /read back/); assert.deepEqual(sim.state.units.get('4.0'), u, 'the unit that was there is back');
  // the slot was empty, or the old unit does not go back either: the error warns not to select it
  const damage = connect({ handle: (b) => { const r = sim.handle(b); if (b[6] === 0x4a) sim.state.units.get(`4.${b[8]}`)[1050] ^= 1; return r; } });
  await assert.rejects(U.loadUnit(damage.g, 0, 4, 12, u, o), /read back.*Do not select/); await assert.rejects(U.loadUnit(damage.g, 0, 4, 0, old, o), /could not be put back.*Do not select/);
  sim.state.units.set('4.0', Uint8Array.from(u)); once = true; await assert.rejects(U.loadUnit(wrong.g, 0, 4, 0, old, o), /The old unit is back/);
});
test('the read-back after a load is repeated when it is cut or differs: only a load that is really wrong goes back', async () => {
  const cut = (x) => Uint8Array.from([...x.slice(0, 300), ...x.slice(303)]), flip = (x) => Object.assign(Uint8Array.from(x), { 300: x[300] ^ 1 }), u = demoUnit(4, 'New', [], 300);
  for (const [harm, writes, reads] of [[[cut], 1, 2], [[flip], 1, 2], [[cut, flip], 1, 3], [[cut, cut, cut], 2, 3]]) {
    const sim = simulate(), old = Uint8Array.from(sim.state.units.get('4.0')), list = [...harm]; let loaded = 0, back = 0;
    const { g, sent } = connect({ handle: (b) => { const r = sim.handle(b); if (b[6] === 0x4a) loaded++; if (b[6] !== 0x1a || loaded !== 1) return r; if (back < reads) back++; const h = list.shift(); return h ? r.map(h) : r; } }), run = U.loadUnit(g, 0, 4, 0, u, { keep: () => 'library', ask: () => true });
    if (writes === 1) { assert.ok((await run).loaded); assert.deepEqual(sim.state.units.get('4.0'), u); } else { await assert.rejects(run, /read back.*The old unit is back/); assert.deepEqual(Uint8Array.from(sim.state.units.get('4.0')), old); }
    assert.equal(sent.filter((m) => m[6] === 0x4a).length, writes, `${harm.length} bad readings`); assert.equal(back, reads);
  }
});
test('the Head Library: exact between two NTS-1, near for others', () => {
  const d = D.initSound(); d[D.AT.osc] = 6; d[D.AT.filter] = 3; d[D.AT.delay] = 2; assert.deepEqual(sound.fromCommon(sound.toCommon(d), D.initSound()).data, d);
  const c = sound.toCommon(d); delete c.extra; const r = sound.fromCommon(c, D.initSound()); assert.ok(D.isSound(r.data)); assert.equal(r.data[D.AT.filter], 3); assert.equal(r.data[D.AT.delay], 2); assert.ok(r.report.approximated.length);
  assert.ok(D.isSound(sound.fromCommon({}, D.initSound()).data));
});
test('messages by name, connections', () => {
  assert.match(def.describe([0xb0, 43, 64]), /Cutoff/); assert.match(def.describe(U.message(0, 0x1a, 4, 2)), /Oscillator 3/); assert.equal(T.link({ output: 'NTS-1 digital kit' }).key, 'usb'); assert.ok(!T.link({ output: 'OCTA' }).can.includes('reply'));
});
