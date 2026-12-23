// The Nord Wave editor against the unit's own OS 2.14 in the board emulator (tools/clavia/wave-emu.mjs). Skipped without
// tools/clavia or the unpacked image. The first run starts the unit from cold and keeps its state in
// re/tmp/clavia-newer/wave.state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/clavia-nordwave.js';
import * as D from '../js/devices/defs/clavia-nordwave-data.js';
import { CATEGORIES } from '../js/devices/defs/clavia-nordwave-params.js';
import { FM, WAVETABLES, MISC } from '../js/devices/defs/clavia-nordwave-texts.js';
import { writeShown, paramRange, readParam } from '../js/core/model/memmap.js';

const lab = await import('../tools/clavia/wave-emu.mjs').catch(() => null);
const path = (p) => new URL(`../re/${p}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), IMG = path('clavia/newer/img'), KEEP = path('tmp/clavia-newer');
const have = !!lab && fs.existsSync(`${IMG}/Nord_Wave_v2.14_main_CODE.bin`);

test('Nord Wave: programs, controllers, stores and program changes agree with the OS', { skip: !have }, async (t) => {
  const e = new lab.WaveEmu(IMG).boot(fs.existsSync(KEEP) ? `${KEEP}/wave.state` : undefined), b = e.b;
  const [P] = def.objects, ctx = { channel: 0, data: {}, deviceId: 0x7f };
  let x = 7; const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
  const random = () => { const d = P.init(); for (const f of Object.values(D.FIELDS)) { D.setBits(d, f, rnd(f.max + 1)); for (const m of f.morph || []) D.setBits(d, m, rnd(2 * f.max + 1) - f.max); } d[32] = rnd(17); return D.withName(d, `Test ${rnd(999)}`); };
  // the messages go out with the editor's own gaps, 54,000 steps a millisecond
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { b.midiIn.push(...m); while (b.midiIn.length) e.run(1e5); e.run((def.gapAfter(m) || def.minGap) * 54000); } };
  /** The answer to a request, null when none comes for 300 ms. */
  const ask = (m) => { b.midiOut.length = 0; b.midiIn.push(...m); for (let i = 0; i < 80 && !b.midiOut.includes(0xf7); i++) { if (i > 32 && !b.midiOut.includes(0xf0)) return null; e.run(5e5); } const o = b.midiOut.splice(0); return o.slice(o.indexOf(0xf0), o.indexOf(0xf7) + 1); };
  const gap = (a, c) => [...(D.nameOf(a) === D.nameOf(c) ? [] : [`${D.nameOf(a)} / ${D.nameOf(c)}`]), ...Object.values(D.FIELDS).flatMap((f) => [f, ...(f.morph || [])].filter((g) => D.getBits(a, g) !== D.getBits(c, g)).map((g) => `${f.id}${g === f ? '' : ' morph'}: ${D.getBits(a, g)} / ${D.getBits(c, g)}`))].slice(0, 8).join('; ');
  const get = () => { const m = ask(P.request(ctx)); assert.ok(m && P.match(m)); return P.decode(m); };
  const words = () => e.text.replace(/\s+/g, ' ').trim();

  await t.test('an empty place selected: no edited program, but the controllers answer', () => {
    assert.match(words(), /Empty program/); assert.equal(ask(D.askEdit()), null); assert.equal(ask(D.askStored(5)), null);
    b.midiOut.length = 0; b.midiIn.push(...D.askControllers()); e.run(3e7); assert.deepEqual(b.midiOut.splice(0).slice(0, 2), [0xb0, 119]);
  });
  await t.test('edit buffer: every value and morph, sent and read back', () => {
    for (let k = 0; k < 6; k++) { const d = random(); send(P.sendAll.build(d, ctx)); assert.deepEqual(get(), d, `program ${k}`); }
  });
  await t.test('Store: refused off the Receive Bank page and with Memory Protect, taken on it; Play', () => {
    const a = random(); send(P.slots.store(0, 5, ctx, a)); assert.match(words(), /Not ready/); assert.equal(ask(D.askStored(5)), null);
    const ready = () => { assert.match(e.menu('3.6', 'MIDI Recv'), /Bank:/); for (let i = 0; i < 9 && !/All/.test(e.text); i++) e.turn(); assert.match(e.text, /Bank:All/); e.hold('4.1'); e.run(5e6); assert.match(e.text, /Ready to receive/); };
    ready(); send(P.slots.store(0, 5, ctx, a)); assert.match(words(), /Memory is locked/); assert.equal(ask(D.askStored(5)), null); e.hold('3.6'); e.run(1e7);
    assert.match(e.menu('4.4', 'Memory'), /On/); assert.match(e.turn(false), /Off/); e.hold('4.4'); e.run(1e7);
    ready(); const list = [[0, 5], [0, 6], [1, 0], [3, 64], [7, 127]].map(([k, i]) => { const d = random(); send(P.slots.store(k, i, ctx, d)); return [k, i, d]; });
    e.hold('3.6'); e.run(1e7); ready(); // a second STORE on the page: OS 2.14 keeps what is there
    for (const [k, i, d] of list) { const m = ask(D.askStored(k * 128 + i)); assert.ok(m && D.isStored(m)); assert.equal(D.numberOf(m), k * 128 + i); assert.deepEqual(D.decode(m), d); }
    assert.equal(ask(D.askStored(300)), null); e.hold('3.6'); e.run(1e7);
    for (const [k, i, d] of list) { send(P.slots.recall(k, i, ctx)); assert.equal(gap(get(), d), '', D.placeOf(k * 128 + i)); assert.ok(words().includes(D.placeOf(k * 128 + i)), words()); }
    const [k, i, d] = list[4]; send([0xb0, 74, D.read(d, 'freqA') ^ 1]); assert.notEqual(gap(get(), d), ''); send([0xc0, i]); assert.notEqual(gap(get(), d), '', 'the selected one again: nothing happens'); send(P.slots.recall(k, i, ctx)); assert.equal(gap(get(), d), '');
  });
  await t.test('the editor\'s own messages for one value at a time', () => {
    let cc = 0; const seen = new Set();
    for (const [w1, w2] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]]) {
      const d = random(); for (const s of D.SLOTS) { D.write(d, `wave1${s}`, w1); D.write(d, `wave2${s}`, w2); }
      send(P.sendAll.build(d, ctx));
      const list = P.params.filter((p0) => { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (p.hidden || p.relayout || p.morph != null || seen.has(p.key)) return false; const m = P.sendParam(p, 0, Uint8Array.from(d), ctx); if (!Array.isArray(m[0])) return false; seen.add(p.key); return true; });
      for (let i = 0; i < list.length; i += 12) for (const end of ['max', 'mid', 'min']) {
        const out = [], keys = [];
        for (const p0 of list.slice(i, i + 12)) { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }, r = paramRange(p), v = end === 'mid' ? (r.min + r.max + 1) >> 1 : r[end]; if (!writeShown(d, p, v, ctx)) continue; out.push(...[P.sendParam(p, readParam(d, p), d, ctx)].flat(Array.isArray(P.sendParam(p, 0, d, ctx)[0]) ? 1 : 0)); keys.push(p.key); cc++; }
        if (out.length) { send(out); assert.equal(gap(get(), d), '', `${end} of ${keys.join(', ')}`); }
      }
    }
    assert.ok(cc > 250, String(cc));
    const d = get(); for (const [key, v] of [['wave1A', 1], ['wave1B', 3], ['wave2A', 1], ['wave2B', 5], ['playing', 3], ['playing', 1], ['tempo', 77], ['tempoFine', 300], ['note2', 7], ['note3', 12], ['mWfreqA', -40], ['mVlevelB', 90], ['mKmixA', -127], ['mVdelAmt', 20], ['category', 6]]) { const p = P.params.find((q) => q.key === key); assert.ok(p, key); writeShown(d, p, v, ctx); assert.equal(readParam(d, p), v, key); send(P.sendParam(p, v, d, ctx)); assert.equal(gap(get(), d), '', key); }
    assert.equal(get()[32], 6);
  });
  await t.test('controllers of the unit, as the editor and the demo unit take them', () => {
    const sim = def.simulate(); let n = 0, d = random(); send(P.sendAll.build(d, ctx)); sim.handle(D.encodeEdit(d));
    const all = D.range(3).flatMap((ch) => D.range(120).filter((c) => ![0, 32].includes(c)).map((c) => [0xb0 | ch, c, rnd(128)]));
    for (let i = 0; i < all.length; i += 6) { const some = all.slice(i, i + 6); send(some); for (const m of some) { d = P.receive(m, d, ctx) ?? d; sim.handle(m); n++; } const now = get(); assert.equal(gap(now, d), '', some.map((m) => `ch ${m[0] & 15} cc ${m[1]} ${m[2]}`).join(', ')); assert.equal(gap(D.decode(sim.handle(D.askEdit())[0]), now), ''); }
    assert.equal(n, 354);
    // the unit's own list of controllers says what the demo unit says (a value that isn't a knob's is sent as the nearest)
    b.midiOut.length = 0; b.midiIn.push(...D.askControllers()); e.run(4e7); const o = b.midiOut.splice(0), got = []; for (let i = 0; i + 2 < o.length; i += 3) got.push(o.slice(i, i + 3));
    const back = Uint8Array.from(P.init()), want = Uint8Array.from(d); let k = 0; for (const m of got) if (D.applyController(back, m[0] & 15, m[1], m[2])) k++;
    assert.equal(k, Object.values(D.FIELDS).filter((f) => f.cc != null).length); for (const f of Object.values(D.FIELDS)) if (f.cc != null && f.id !== 'tempo') assert.equal(D.read(back, f.id), D.read(want, f.id), f.id); assert.equal(D.read(back, 'tempo') >> 9, D.read(want, 'tempo') >> 9);
  });
  await t.test('names, categories, waveforms on the display', () => {
    const settle = (re) => { for (let i = 0; i < 60 && !re.test(words()); i++) e.run(5e6); return words(); };
    for (const c of [0, 5, 16]) { const d = D.withName(P.init(), 'Sixteen letters!'); d[32] = c; send(D.encodeEdit(d)); const re = new RegExp(`^Sixteen letters!.*${CATEGORIES[c]}$`); assert.match(settle(re), re); }
    const same = (a, l) => assert.ok(a.replace(/ \(/, '(').endsWith(l.replace(/ \(/, '(')), `${a} / ${l}`);
    // the wave button steps through the kinds; a click of the oscillator's dial goes to the next one
    const step = (dial) => { const [p, q] = dial ? [8, 4] : [32, 16]; for (const v of [p, p | q, q, 0]) { e.sw[7] = v; e.run(3e5); } e.run(1.4e7); return words(); };
    for (const [w, id, l] of [[1, 'table1', WAVETABLES], [2, 'fm1', FM], [3, 'misc1', MISC]]) for (const n of [1, l.length - 1]) { const d = P.init(); D.write(d, 'wave1A', w); D.write(d, `${id}A`, n - 1); send(D.encodeEdit(d)); same(step(0), l[n]); assert.equal(D.read(get(), `${id}A`), n); }
    { const d = P.init(); D.write(d, 'wave2A', 2); D.write(d, 'fm2A', 9); send(D.encodeEdit(d)); same(step(1), FM[10]); }
  });
  await t.test('damaged dumps, and the demo\'s programs', () => {
    const d = get(), bad = P.sendAll.build(random(), ctx); bad[99] ^= 1; send(bad); assert.equal(gap(get(), d), ''); assert.equal(D.isProgram(bad), false);
    const sim = def.simulate(); for (let n = 0; n < 5; n++) { sim.handle([0xc0, n]); send(P.sendAll.build(sim.state.edit, ctx)); assert.deepEqual(get(), sim.state.edit, D.nameOf(sim.state.edit)); }
  });
});
