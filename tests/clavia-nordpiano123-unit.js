// The checks of a Nord Piano, Piano 2 or Piano 3 editor against the unit's own program in the board emulator
// (tools/clavia/piano123-emu.mjs): the words of every value, whole programs, control changes both ways, stores, program changes, empty places,
// older formats. Skipped without the tool or the unpacked program (re/clavia/newer/img). A first run starts the unit from
// cold and keeps its state in re/tmp/clavia-newer. PIANO123_TOOL and PIANO123_IMG name other places.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { UNITS, range, setBits, getBits } from '../js/devices/defs/clavia-nordpiano123-data.js';
import * as S from '../js/devices/defs/clavia-nord-sysex.js';
import { soundsOf } from '../js/devices/defs/clavia-nord-cbin.js';
import { writeShown, paramRange, readParam, formatParam } from '../js/core/model/memmap.js';

const path = (p) => new URL(`../${p}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TOOL = process.env.PIANO123_TOOL ?? path('tools/clavia/piano123-emu.mjs'), IMG = process.env.PIANO123_IMG ?? path('re/clavia/newer/img'), KEEP = path('re/tmp/clavia-newer');
// the unit's tables of names and text routines: the control and its number in the table
const FX2 = 'fx1On fx1Part fx1 rate1 fx2On fx2Part fx2 rate2 delOn delPart feedback tempo delWet';
const WORDS = {
  1: [[0x300ba064, 'bass midFreq mid treble rate1 fx1 rate2 fx2 drive amp wet verb eqOn fx1On fx2On ampOn verbOn'], [0x300ba522, '- - - - - - - - touch noise res transOn']],
  2: [[0x3014a906, 'split point transOn - touch sustPed'], [0x3014ad7a, `${FX2} eqOn eqPart midFreq treble mid bass ampOn ampPart amp drive verbOn verb wet`], [0x3014b0e4, 'pianoOn pianoLvl pianoOct - - - acoustics noise'], [0x3014b2ca, 'synOn synLvl synOct attack release']],
  3: [[0x300da1e4, '- - pianoOct synOct - - - - - split - transOn - mono - - pianoLvl synLvl - pianoOn synOn - - point'], [0x300da9be, `${FX2} - eqOn - midFreq treble mid bass ampOn ampPart amp drive verbOn bright verb wet - - - - - fx1Ped deep eqPart`], [0x300daf9c, '- type - - acoustics noise touch - - - pianoPed'], [0x300db3d0, '- attack release - - - - dynamics filVel synPed']],
};
/** The displays leave out the "s" and "ms" that their letter shapes have no room for. */
const plain = (k, id, t) => { let x = t.replace(/\s+/g, ' ').trim(); if (/^(attack|release)$/.test(id) && !/s$|^Sus/.test(x)) x += 's'; return x; };
const FACTORY = { 1: 'Nord Piano Factory Restore v1.02 revA.npb', 2: 'Nord Piano 2 Factory Restore v1.1 revA.np2b', 3: 'Nord_Piano_3_Factory_Restore_RevC.np3b' };

export async function againstUnit(k, def) {
  const have = fs.existsSync(TOOL) && fs.existsSync(`${IMG}/np${k}_CODE.bin`), U = UNITS[`p${k}`], [P] = def.objects, ctx = { channel: 0, data: {}, deviceId: 0x7f };
  const zip = `Z:/firmwares/Clavia/Piano/${FACTORY[k]}`;
  test(`${U.NAME}: every program of the maker's own set opens and goes back unchanged`, { skip: !fs.existsSync(zip) }, async () => {
    const list = await soundsOf(Object.assign(new Blob([fs.readFileSync(zip)]), { name: 'set.zip' }), [U.kind, U.live]); let n = 0;
    for (const e of list) { const b = Uint8Array.from(await e.bytes()), [x] = def.readFile(e.name, b) ?? []; assert.ok(x, e.name); if (b[25] === U.FORMAT) assert.deepEqual(U.files.file(x.data).slice(24, -2), b.slice(24, -2)); n++; }
    assert.equal(n, { 1: 125, 2: 245, 3: 205 }[k]);
  });
  test(`${U.NAME}: words, programs, control changes, stores and program changes agree with the unit's own program`, { skip: !have }, async (t) => {
    const { PianoEmu } = await import(pathToFileURL(TOOL)), e = new PianoEmu(IMG, `np${k}`), b = e.b; e.start(fs.existsSync(KEEP) ? `${KEEP}/np${k}.start` : null);
    let x = 11; const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
    const random = () => { const d = U.initProgram(); for (const f of Object.values(U.FIELDS)) U.write(d, f.id, rnd(f.max + 1)); return U.withName(d, `Test ${rnd(999)}`); };
    // the pauses are the editor's own, 54 000 steps to the millisecond; a byte takes 17 300
    const send = (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { b.midiIn.push(...m); e.run(m.length * 17300 + Math.max(def.minGap, def.gapAfter(m)) * 54000); } };
    const ask = (m) => { b.midiOut.length = 0; b.midiIn.push(...m); for (let i = 0; i < 200 && b.midiOut.at(-1) !== 0xf7; i++) { if (i > 60 && !b.midiOut.includes(0xf0)) return null; e.run(2e5); } const o = b.midiOut.splice(0); return o.slice(o.indexOf(0xf0)); };
    const gap = (a, c) => [...(U.nameOf(a) === U.nameOf(c) ? [] : [`${U.nameOf(a)} / ${U.nameOf(c)}`]), ...Object.values(U.FIELDS).filter((f) => getBits(a, f) !== getBits(c, f)).map((f) => `${f.id}: ${getBits(a, f)} / ${getBits(c, f)}`)].join(', ');
    const get = () => { const m = ask(P.request(ctx)); assert.ok(m && P.match(m), 'no edited program'); return P.decode(m); };
    /** Piano 2: a message about a received program stands on the display for two seconds; a program change does nothing meanwhile. */
    const settle = () => { if (k === '2') for (let i = 0; i < 16 && /Received/.test(e.text); i++) e.run(1e7); };
    let programs = 0, controllers = 0, words = 0; e.modes();

    await t.test('the words of every value', () => {
      for (const [table, ids] of WORDS[k]) ids.split(' ').forEach((id, i) => {
        if (id === '-') return; const d = U.initProgram(), p0 = P.params.find((p) => p.key === id), f = U.FIELDS[id]; assert.ok(p0, id); if (id === 'point') U.write(d, 'split', 1);
        e.words(table, i, f.max + 1).forEach((w, v) => { U.write(d, id, v); const p = { ...p0, ...(p0.dynamic?.(d) ?? {}) }, n = readParam(d, p), mine = p.options ? p.options.find(([o]) => o === n)?.[1] : formatParam(p, n); assert.equal(mine, plain(k, id, w), `${id} ${v}`); words++; });
      });
    });
    await t.test('whole programs: every value, sent and read back', () => {
      assert.equal(gap(get(), U.withName(U.initProgram(), U.nameOf(get()))), '', 'the start values');
      for (let i = 0; i < 10; i++) { const d = random(); send(P.sendAll.build(d, ctx)); assert.equal(gap(get(), d), '', `program ${i}`); programs++; }
      if (k === '1') for (let v = 0; v < 6; v++) { const d = random(); U.write(d, 'type', v); send(U.encodeEdit(d)); assert.equal(ask(P.request(ctx))[9], U.encodeEdit(d)[9], `type ${v}`); }
    });
    await t.test("the editor's own message for every value of every control", () => {
      const d = random(); send(P.sendAll.build(d, ctx)); let whole = 0, live = 0;
      for (const p0 of P.params) { const p = { ...p0, ...(p0.dynamic?.(d) || {}) }; if (p.hidden) continue; if (U.ccOf(p.id) == null) { if (!p.options) continue; whole++; } else live++;
        for (const end of ['max', 'min']) { writeShown(d, p, paramRange(p)[end], ctx); send(P.sendParam(p, readParam(d, p), d, ctx)); controllers++; } const v = paramRange(p); writeShown(d, p, v.min + rnd(v.max - v.min + 1), ctx); send(P.sendParam(p, readParam(d, p), d, ctx)); controllers++; assert.equal(gap(get(), d), '', p.key); }
      t.diagnostic(`${live} controls by control change, ${whole} as whole programs`);
    });
    await t.test('any control change, as the editor and the demo unit take it', () => {
      const sim = def.simulate(), same = (d) => { U.setId(d, 'p', 0); U.setId(d, 's', 0); return d; }; // what names a sound the unit writes itself
      let d = same(random()); send(P.sendAll.build(d, ctx)); sim.handle(U.encodeEdit(d)); const all = range(120).filter((c) => ![0, 32, 48, 49, 64, 66, 67].includes(c)).flatMap((c) => [[0xb0, c, rnd(128)], [0xb0, c, rnd(128)]]);
      for (let i = 0; i < all.length; i += 6) { const some = all.slice(i, i + 6); send(some); for (const m of some) { d = P.receive(m, d, ctx) ?? d; sim.handle(m); controllers++; } assert.equal(gap(same(get()), d), '', some.map((m) => m.slice(1).join()).join(' ')); }
      assert.equal(gap(sim.state.edit, d), '', 'demo unit');
    });
    await t.test('Memory Protect refuses; then stores, reads, Play and empty places', () => {
      const first = random(); send(P.slots.store(0, 20, ctx, first)); e.run(2e7); assert.equal(ask(U.askStored(20)), null, 'protected'); e.unprotect().modes();
      const at = { 1: [[0, 0], [0, 29], [1, 7], [3, 29]], 2: [[0, 0], [0, 59], [1, 59], [2, 7]], 3: [[0, 0], [0, 49], [1, 30], [2, 27]] }[k], n = ([p, i]) => range(p).reduce((s, j) => s + P.slots.count(j), i);
      const list = at.map((p) => { const d = random(); send(P.slots.store(...p, ctx, d)); return [p, d]; }); e.run(3e7); settle();
      for (const [p, d] of [...list].reverse()) { const m = ask(U.askStored(n(p))); assert.ok(m && U.isStored(m), U.placeOf(n(p))); assert.equal(U.numberOf(m), n(p)); assert.equal(gap(U.decode(m), d), ''); programs++; send(P.slots.recall(...p, ctx)); e.run(3e6); assert.equal(gap(get(), d), '', `Play ${U.placeOf(n(p))}`); if (k !== '3') assert.ok(e.text.includes(U.placeOf(n(p)).replace(/^A 24/, 'A:24').replace(/^([AB]) (\d\d)?(\d)?:/, (_, l, a, c) => `${l}:${a ?? `0${c}`}:`)), e.text); }
      assert.equal(ask(U.askStored(66)), null); if (k === '1') return;
      // an empty place loads the start values and keeps the name; a place beyond the reach of the messages is read like this
      for (const m of U.load(0, 200 % U.count === 0 ? 150 : 200)) { send(m); e.run(3e6); } const d = get(); assert.ok(U.isEmpty(d), 'empty place');
      for (const m of U.load(0, n(at[1]))) { send(m); e.run(3e6); } assert.equal(gap(get(), list[1][1]), ''); for (const m of U.load(0, n(at[1]))) { send(m); e.run(3e6); } assert.equal(gap(get(), list[1][1]), '', 'the same place again');
    });
    await t.test('older formats: what the unit loads is what the editor reads', () => {
      const made = []; let n = 40;
      for (const f of U.older) for (let i = 0; i < 5; i++) { const d = random(), at = k === '1' ? 11 : 9, a = U.encodeStored(n, d).slice(0, -2); a[at - 1] = f; const bits = S.toSeven([0, f, ...d.slice(32)]); a.splice(at + 32, bits.length, ...bits); const m = [...a, S.crc(a), 0xf7]; assert.ok(U.isStored(m)); send(m); made.push([n++, m, f]); }
      e.run(3e7); settle(); for (const [p, m, f] of made) { const r = ask(U.askStored(p)); assert.deepEqual(U.decode(r), U.decode(m)); send(U.select(0, p)); e.run(3e6); assert.equal(gap(get(), U.decode(m)), '', `format ${f}, place ${p}`); programs++; }
    });
    await t.test('damaged dumps, and the demo programs', () => {
      const d = random(); send(U.encodeEdit(d)); const bad = U.encodeEdit(random()); bad[60] ^= 1; send(bad); e.run(3e7); assert.equal(gap(get(), d), ''); assert.equal(U.isProgram(bad), false);
      const sim = def.simulate(); for (let n = 0; n < 5; n++) { for (const m of U.select(0, n)) sim.handle(m); send(P.sendAll.build(sim.state.edit, ctx)); assert.equal(gap(get(), sim.state.edit), ''); programs++; }
    });
    t.diagnostic(`${words} words, ${programs} programs, ${controllers} control changes`);
  });
}
