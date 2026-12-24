// The Nord Electro 5 editor against the unit's own OS 2.04 in the board emulator (tools/clavia/electro5-emu.mjs). Skipped
// without tools/clavia or the unpacked image. The first run starts the unit from cold (about four minutes) and keeps its
// state in re/tmp/clavia-newer/e5.boot0.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import v8 from 'node:v8';
import def from '../js/devices/defs/clavia-nordelectro5.js';
import * as D from '../js/devices/defs/clavia-nordelectro5-data.js';
import { writeShown, paramRange, readParam } from '../js/core/model/memmap.js';

const lab = await import('../tools/clavia/electro5-emu.mjs').catch(() => null);
const path = (p) => new URL(`../re/${p}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), IMG = path('clavia/newer/img'), KEEP = path('tmp/clavia-newer');
const have = !!lab && fs.existsSync(`${IMG}/Nord_Electro_5_v2.04_main_CODE.bin`);

test('Nord Electro 5: programs, controllers, stores and program changes agree with the OS', { skip: !have }, async (t) => {
  const e = new lab.Electro5Emu(IMG), b = e.b, kept = `${KEEP}/e5.boot0`;
  if (fs.existsSync(kept)) e.load(v8.deserialize(fs.readFileSync(kept))); else { e.run(1.4e9); if (fs.existsSync(KEEP)) fs.writeFileSync(kept, v8.serialize(e.save())); }
  const [P] = def.objects, ctx = { channel: 0, data: {}, deviceId: 0x7f };
  let x = 11; const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
  const random = () => { const d = new Uint8Array(D.SIZE); for (const f of Object.values(D.FIELDS)) D.setBits(d, f, rnd(f.max + 1)); D.write(d, 'live', 0); return D.withName(d, `Test ${rnd(999)}`); };
  // the pauses are the editor's own, 54 000 steps to the millisecond; a byte takes 17 300
  const send = (out) => { e.shown.length = 0; for (const m of Array.isArray(out[0]) ? out : [out]) { b.midiIn.push(...m); e.run(m.length * 17300 + Math.max(def.minGap, def.gapAfter(m)) * 54000); } };
  const ask = (m) => { b.midiOut.length = 0; b.midiIn.push(...m); for (let i = 0; i < 200 && b.midiOut.at(-1) !== 0xf7; i++) { if (i > 60 && !b.midiOut.includes(0xf0)) return null; e.run(2e5); } const o = b.midiOut.splice(0); return o.slice(o.indexOf(0xf0)); };
  const gap = (a, c) => [...(D.nameOf(a) === D.nameOf(c) ? [] : [`${D.nameOf(a)} / ${D.nameOf(c)}`]), ...Object.values(D.FIELDS).filter((f) => D.getBits(a, f) !== D.getBits(c, f)).map((f) => `${f.id}: ${D.getBits(a, f)} / ${D.getBits(c, f)}`)].join(', ');
  const get = () => { const m = ask(P.request(ctx)); assert.ok(m && P.match(m)); return P.decode(m); };
  const texts = () => e.shown.join(' | ');
  let programs = 0, controllers = 0;

  await t.test('edit buffer: every value, sent and read back', () => {
    for (let k = 0; k < 12; k++) { const d = random(); send(P.sendAll.build(d, ctx)); assert.equal(gap(get(), d), '', `program ${k}`); programs++; }
  });
  await t.test('Memory Protect refuses; then stores, reads, Play, empty places and the end of the reach', () => {
    e.run(3e7); send(P.slots.store(0, 40, ctx, random())); e.run(1e7); assert.match(texts(), /Write Protected/); assert.equal(ask(D.askStored(40)), null);
    b.hook(0x3005777a, () => 0); // Memory Protect: Off
    const list = [[0, 0], [0, 49], [1, 0], [1, 37], [2, 27]].map(([k, i]) => { const d = random(); send(P.slots.store(k, i, ctx, d)); return [k, i, d]; }); e.run(3e7);
    for (const [k, i, d] of list) {
      const n = k * 50 + i, m = ask(D.askStored(n)); assert.ok(D.isStored(m), D.placeOf(n)); assert.equal(D.numberOf(m), n); assert.equal(gap(D.decode(m), d), ''); programs++;
      send(P.slots.recall(k, i, ctx)); assert.ok(texts().includes(`${D.placeOf(n)} ${D.nameOf(d)}`), texts()); assert.equal(gap(get(), d), '', D.placeOf(n));
    }
    assert.equal(ask(D.askStored(77)), null);
    // the selected one again: loaded again
    send(P.sendAll.build(random(), ctx)); send(P.slots.recall(2, 27, ctx)); assert.equal(gap(get(), list[4][2]), '');
    // an empty place loads the start values and keeps the name
    for (const [k, i] of [[0, 8], [3, 0], [8, 49]]) { send(P.slots.recall(k, i, ctx)); const d = get(); assert.ok(D.isEmpty(d)); assert.equal(D.nameOf(d), D.nameOf(list[4][2])); assert.match(texts(), new RegExp(`${P.slots.slotLabel(k, i)} Empty Program`)); }
    assert.ok(D.isEmpty(D.initProgram()));
  });
  await t.test('the messages work on the program also while Live or a set list plays; controller 48 brings it back', () => {
    const d = random(); send(P.sendAll.build(d, ctx));
    for (const m of [[[0xb0, 48, 64], [0xc0, 0]], [[0xb0, 48, 127], [0xc0, 2]]]) { send(m); e.run(1e7); send([[0xb0, 111, D.read(d, 'drive') ^ 64]]); assert.equal(gap(get(), d), ''); send([D.programMode(0)]); e.run(1e7); assert.equal(gap(get(), d), ''); }
    send([[0xb0, 111, D.read(d, 'drive') ^ 64]]); assert.notEqual(gap(get(), d), '');
  });
  await t.test('the editor\'s own messages for one value at a time', () => {
    const seen = new Set(); let whole = 0;
    for (const [model, two] of [[0, 0], [1, 1], [2, 0], [3, 1], [4, 0], [2, 1], [3, 0], [4, 1]]) {
      const d = random(); D.write(d, 'organ', model); D.write(d, 'type', 4); for (const o of 'bpvf') { D.write(d, `sel${o}`, two); D.write(d, `sel${o}U`, two); }
      send(P.sendAll.build(d, ctx));
      const list = P.params.filter((p0) => { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (p.hidden || p.key === 'organ' || seen.has(`${p.key}`) || D.ccOf(d, p.id) == null) return false; seen.add(p.key); return true; });
      for (let i = 0; i < list.length; i += 12) for (const end of ['max', 'min']) {
        const keys = [];
        for (const p0 of list.slice(i, i + 12)) { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (!writeShown(d, p, paramRange(p)[end], ctx)) continue; send(P.sendParam(p, readParam(d, p), d, ctx)); keys.push(p.key); controllers++; }
        if (keys.length) assert.equal(gap(get(), d), '', `${end} of ${keys.join(', ')}`);
      }
      for (const p0 of P.params) { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (p.hidden || D.ccOf(d, p.id) != null || p.key === 'live' || rnd(2)) continue; writeShown(d, p, paramRange(p)[rnd(2) ? 'max' : 'min'], ctx); send(P.sendParam(p, readParam(d, p), d, ctx)); assert.equal(gap(get(), d), '', p.key); whole++; }
    }
    for (const v of [0, 1, 2, 3, 4]) { const d = get(); writeShown(d, P.params.find((p) => p.key === 'organ'), v, ctx); send(P.sendParam(P.params.find((p) => p.key === 'organ'), v, d, ctx)); assert.equal(gap(get(), d), '', `model ${v}`); controllers++; }
    assert.ok(seen.size > 90, `${seen.size} controls`); assert.ok(whole > 40, `${whole} whole programs`);
    t.diagnostic(`${seen.size} controls by controller, ${whole} as whole programs`);
  });
  await t.test('controllers of the unit, as the editor and the demo unit take them', () => {
    // what names a piano or sample, and where the rotors stopped, the unit writes itself
    const sim = def.simulate(), same = (d) => { D.setId(d, 'p', 0); D.setId(d, 's', 0); D.write(d, 'y1', 0); D.write(d, 'y2', 0); return d; };
    // 25 brings the drawbars of the panel along, 44 and 45 need pianos in the memory, 48 and 49 leave the program
    const skip = new Set([0, 25, 32, 44, 45, 48, 49, 64, 66, 67]);
    for (let k = 0; k < 5; k++) {
      let d = same(random()); D.write(d, 'organ', k); D.write(d, 'selbU', D.read(d, 'selb')); send(P.sendAll.build(d, ctx)); sim.handle(D.encodeEdit(d));
      const all = D.range(120).filter((c) => !skip.has(c) && (c !== 9 || k > 2)).map((c) => [0xb0, c, rnd(128)]);
      for (let i = 0; i < all.length; i += 6) { const some = all.slice(i, i + 6); send(some); for (const m of some) { d = P.receive(m, d, ctx) ?? d; sim.handle(m); controllers++; } const now = get(); assert.equal(gap(same(now), same(Uint8Array.from(d))), '', some.map((m) => `cc ${m[1]} ${m[2]}`).join(', ')); }
      assert.equal(gap(sim.state.edit, d), '', 'demo unit');
    }
  });
  await t.test('damaged dumps, and the demo\'s programs', () => {
    const d = get(), bad = D.encodeEdit(random()); bad[99] ^= 1; send(bad); assert.equal(gap(get(), d), ''); assert.equal(D.isProgram(bad), false);
    const sim = def.simulate(); for (let n = 0; n < 5; n++) { sim.handle([0xc0, n]); send(P.sendAll.build(sim.state.edit, ctx)); assert.equal(gap(get(), sim.state.edit), ''); programs++; }
  });
  t.diagnostic(`${programs} programs, ${controllers} controllers`);
});
