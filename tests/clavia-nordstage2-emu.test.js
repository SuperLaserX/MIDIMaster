// The Nord Stage 2 / 2 EX editor against the unit's own OS 3.00 in the board emulator (tools/clavia/electro3-emu.mjs, model
// s2). Skipped without tools/clavia or the unpacked image. The first run starts the unit from cold (about four minutes) and
// keeps its state in re/tmp/clavia-newer/s2.boot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/clavia-nordstage2.js';
import * as D from '../js/devices/defs/clavia-nordstage2-data.js';
import { writeShown, paramRange, readParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const lab = await import('../tools/clavia/electro3-emu.mjs').catch(() => null);
const path = (p) => new URL(`../re/${p}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), IMG = path('clavia/newer/img'), KEEP = path('tmp/clavia-newer');
const have = !!lab && fs.existsSync(`${IMG}/Nord_Stage_2_v3.00_main_CODE.bin`);

test('Nord Stage 2: programs, sounds, controllers, stores and program changes agree with the OS', { skip: !have }, async (t) => {
  const e = new lab.ElectroEmu(IMG, 's2').boot(fs.existsSync(KEEP) ? `${KEEP}/s2.boot` : undefined), b = e.b;
  const [P, S] = def.objects, ctx = { channel: 0, data: {}, deviceId: 0x7f };
  let x = 11; const rnd = (n) => { x = step(x); return (x >> 8) % n; };
  const fill = (F, size) => { const d = new Uint8Array(size); for (const f of Object.values(F)) { D.setBits(d, f, rnd(f.max + 1)); for (const m of f.morph || []) D.setBits(d, m, rnd(2 * f.max + 1) - f.max); } d[32] = rnd(32); return D.withName(d, `Test ${rnd(999)}`); };
  const random = () => { const d = fill(D.FIELDS, D.SIZE); for (const s of D.SLOTS) D.write(d, `wave${s}`, rnd(D.WAVE_COUNT[D.read(d, `kind${s}`)])); return d; };
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { b.midiIn.push(...m); while (b.midiIn.length) e.run(1e5); e.run(m[0] !== 0xf0 ? (m[0] >> 4 === 0xc ? 1e7 : 4e5) : D.isStored(m) || D.isStoredSound(m) ? 1e7 : 3e6); } };
  /** The answer to a request, null when none comes for half a second (160 ms were seen behind three stores). */
  const ask = (m) => { b.midiOut.length = 0; b.midiIn.push(...m); for (let i = 0; i < 400 && b.midiOut.at(-1) !== 0xf7; i++) { if (i > 140 && !b.midiOut.includes(0xf0)) return null; e.run(2e5); } const o = b.midiOut.splice(0); return o.slice(o.indexOf(0xf0)); };
  // (y1 and y2 are written by the unit when the rotor has stopped)
  const gap = (a, c, F = D.FIELDS) => [...(D.nameOf(a) === D.nameOf(c) ? [] : [`${D.nameOf(a)} / ${D.nameOf(c)}`]), ...Object.values(F).filter((f) => !/^y[12]$/.test(f.id)).flatMap((f) => [f, ...(f.morph || [])].filter((g) => D.getBits(a, g) !== D.getBits(c, g)).map((g) => `${f.id}${g === f ? '' : ' morph'}: ${D.getBits(a, g)} / ${D.getBits(c, g)}`))].slice(0, 8).join('; ');
  const get = () => { const m = ask(P.request(ctx)); assert.ok(m && P.match(m)); return P.decode(m); };

  await t.test('edit buffer: every value and morph, sent and read back; the synths of both slots', () => {
    for (let k = 0; k < 4; k++) { const d = random(); send(P.sendAll.build(d, ctx)); assert.deepEqual(get(), d, `program ${k}`); }
    const d = get();
    for (const n of [0, 1]) {
      S.target.set(n); const s = fill(D.SOUND_FIELDS, D.SOUND_SIZE); send(S.sendAll.build(s, ctx)); d.set(D.withSound(d, D.SLOTS[n], s)); assert.equal(gap(get(), d), '');
      const m = ask(S.request(ctx)); assert.ok(S.match(m)); assert.equal(gap(S.decode(m), s, D.SOUND_FIELDS), '');
    }
    S.target.set(0);
  });
  await t.test('Memory Protection refuses, then stored programs, sounds, empty places, Play and Live', () => {
    send(P.slots.store(0, 7, ctx, random())); assert.match(e.text, /Write Protected/); assert.equal(ask(D.askStored(7)), null);
    e.hold('b1.7', 'b16.6'); for (let i = 0; i < 40 && !e.text.startsWith('Memory'); i++) e.hold('b4.7'); assert.match(e.text, /Protection: {3}On/); assert.match(e.dial('b128', 4, false), /Protection: {2}Off/); e.hold('b64.7'); e.hold('b1.7');
    const list = [[0, 0], [1, 37], [3, 99]].map(([k, i]) => { const d = random(); send(P.slots.store(k, i, ctx, d)); return [k, i, d]; });
    for (const [k, i, d] of list) { const m = ask(D.askStored(k * 100 + i)); assert.ok(D.isStored(m)); assert.equal(D.numberOf(m), k * 100 + i); assert.deepEqual(D.decode(m), d); send(P.slots.recall(k, i, ctx)); assert.equal(gap(get(), d), '', D.placeOf(k * 100 + i)); }
    for (const i of [0, 120, 299]) { const s = fill(D.SOUND_FIELDS, D.SOUND_SIZE); send(S.slots.store(0, i, ctx, s)); const m = ask(D.askStoredSound(i)); assert.ok(D.isStoredSound(m)); assert.equal(D.numberOf(m), i); assert.deepEqual(D.decode(m), s); }
    assert.equal(ask(D.askStored(150)), null); assert.equal(ask(D.askStoredSound(150)), null);
    { const d = get(); send([0xc0, 99]); assert.deepEqual(get(), d); } // the selected one again: nothing happens
    const d = random(); e.run(2e7); send(P.slots.store(4, 2, ctx, d)); send(P.slots.recall(1, 37, ctx)); assert.equal(gap(get(), list[1][2]), ''); send(P.slots.recall(4, 2, ctx)); assert.equal(gap(D.withName(get(), ''), D.withName(d, '')), '', 'Live 3'); // its name is not kept
  });
  await t.test('the editor\'s own messages for one value at a time', () => {
    // the same division again: nothing goes out, so nothing changes here either
    { const d = get(); for (const [k, clk, v, was] of [['arpDivA', 1, 8, 29], ['arpRateA', 0, 29, 29]]) { D.write(d, 'arpClkA', clk); D.write(d, 'arpDivA', 8); D.write(d, 'arpRateA', was); const copy = d.slice(), p = P.params.find((q) => q.key === k); assert.equal(writeShown(d, p, v, ctx), null); assert.deepEqual(d, copy, k); } }
    // a waveform controller above sample 127 as well
    { const d = get(); D.write(d, 'focus', 0); D.write(d, 'kindA', 3); D.write(d, 'waveA', 978); send(P.sendAll.build(d, ctx)); send([0xb0, 44, 14]); assert.equal(D.read(get(), 'waveA'), 14); assert.equal(D.read(P.receive([0xb0, 44, 14], d, ctx) ?? d, 'waveA'), 14); }
    let cc = 0; const seen = new Set();
    for (const [n, model, two, clk] of [[0, 0, 0, 0], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 0, 0], [0, 2, 0, 0], [1, 2, 1, 1]]) {
      const d = random(), s = D.SLOTS[n]; D.write(d, 'focus', n); D.write(d, 'organ', model); D.write(d, 'zones', 2);
      for (const l of 'BVF') D.write(d, `sel${l}${s}`, two); for (const k of ['arp', 'lfo', 'fx1', 'fx2', 'del']) D.write(d, `${k}Clk${s}`, clk); D.write(d, `kind${s}`, [0, 1, 2][model]); D.write(d, `wave${s}`, [0, 2, 1][model]);
      send(P.sendAll.build(d, ctx));
      const list = P.params.filter((p0) => { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (p.hidden || p.relayout || p.morph != null || seen.has(p.key)) return false; const o = Uint8Array.from(d), m = P.sendParam(p, 0, o, ctx); if (!Array.isArray(m[0])) return false; seen.add(p.key); return true; });
      // sixteen at a time: the whole program is compared after each batch, so one that went astray shows
      for (let i = 0; i < list.length; i += 16) for (const end of ['max', 'min']) {
        const out = [], keys = [];
        for (const p0 of list.slice(i, i + 16)) { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (!writeShown(d, p, paramRange(p)[end], ctx)) continue; out.push(...P.sendParam(p, readParam(d, p), d, ctx)); keys.push(p.key); cc++; }
        if (out.length) { send(out); assert.equal(gap(get(), d), '', `${end} of ${keys.join(', ')}`); }
      }
    }
    assert.ok(cc > 200, String(cc));
    // the ones that change what is shown, one after another; then some that go as a whole program
    const d = get(); for (const [key, v] of [['organA', 0], ['organA', 1], ['kindA', 5], ['kindB', 4], ['selVA', 1], ['fx1ClkA', 1], ['fx1ClkB', 0], ['playing', 2], ['playing', 0], ['zones', 1], ['tempo', 131], ['rotWheel', 1], ['mWfreqA', -40], ['mPdelAmtB', 90], ['extProgB', 12], ['category', 6], ['typeA', 2], ['organStickA', 1]]) { const p = P.params.find((q) => q.key === key); assert.ok(p, key); writeShown(d, p, v, ctx); assert.equal(readParam(d, p), v, key); send(P.sendParam(p, v, d, ctx)); assert.equal(gap(get(), d), '', key); }
  });
  await t.test('controllers of the unit, as the editor and the demo unit take them', () => {
    const sim = def.simulate(); let n = 0;
    // with no pianos in the memory the OS keeps its piano for controller 29; what names a piano or sample it finds itself. With no
    // samples in it, 45 moves Shape for a sample too: the OS (3018ffde) asks whether a real sample plays (then Skip Attack, as here)
    const skip = new Set([29, 64, 66, 67]), same = (d) => { for (const s of D.SLOTS) { D.setId(d, 'p', s, 0); D.setId(d, 's', s, 0); } return d; };
    for (let k = 0; k < 2; k++) {
      let d = random(); D.write(d, 'focus', k); d = same(d); send(P.sendAll.build(d, ctx)); sim.handle(D.encodeEdit(d));
      const all = D.range(120).filter((c) => !skip.has(c) && ![0, 32].includes(c)).map((c) => [0xb0, c, rnd(128)]);
      for (let i = 0; i < all.length; i += 6) { const some = all.slice(i, i + 6).filter((m) => m[1] !== 45 || D.read(d, `kind${D.SLOTS[D.read(d, 'focus')]}`) !== 3); send(some); for (const m of some) { d = P.receive(m, d, ctx) ?? d; sim.handle(m); n++; } const now = get(); assert.equal(gap(same(now), same(Uint8Array.from(d))), '', some.map((m) => `cc ${m[1]} ${m[2]}`).join(', ')); assert.equal(gap(same(D.decode(sim.handle(D.askEdit())[0])), now), ''); }
    }
    assert.ok(n > 200);
  });
  await t.test('damaged dumps, and the demo\'s programs', () => {
    const d = get(), bad = P.sendAll.build(random(), ctx); bad[99] ^= 1; send(bad); assert.equal(gap(get(), d), ''); assert.equal(D.isProgram(bad), false);
    const sim = def.simulate(); for (let n = 0; n < 6; n++) { sim.handle([0xc0, n]); send(P.sendAll.build(sim.state.edit, ctx)); assert.deepEqual(get(), sim.state.edit, D.nameOf(sim.state.edit)); }
  });
});
