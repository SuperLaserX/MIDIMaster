// The Kaossilator editors against the units' own programs in our emulator (tools/korg/kopro/machine.mjs); skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pro from '../js/devices/defs/korg-kaossilator-pro.js';
import plus from '../js/devices/defs/korg-kaossilator-pro-plus.js';
import * as D from '../js/devices/defs/korg-kaossilator-data.js';
import * as L from '../js/devices/defs/korg-kaossilator-loop.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

let E = null; try { E = await import('../tools/korg/kopro/machine.mjs'); if (!E.have('pro') || !E.have('plus')) E = null; } catch { /* not here */ }
// where each program keeps things: factory settings in the ROM; in its memory the global settings, the program that plays, the pad's place
const AT = { pro: { global: 0x312c8 }, plus: { global: 0x2b690 } }, RAM = 0xffbe5c;
const UNITS = [['pro', pro], ['plus', plus]], skip = !E && 'needs the units\' programs';
function boot(kind) { const m = new E.KoproMachine(kind); for (let i = 0; i < 128; i++) m.ee[0x78 + i] = m.rom.readUInt16BE(AT[kind].global + 2 * i); m.boot(); m.run(1e6); m.takeOut(); return m; }
/** The app's client on the emulated unit. */
function connect(m, channel = 0) {
  const g = { channel, client: { request: async (q, o) => { const r = Uint8Array.from(m.ask([...q], 2e8)); if (r.length && o.match(null, r)) return { raw: r }; throw new Error('no answer'); } } };
  return { g, ctx: { channel, data: {} }, send: (l) => { for (const b of l) m.send([...b], 3e6); }, toast() {} };
}
/** The transfer's io on the emulated unit: waitFor is asked for before send. */
function ioOf(m) { let want = null; return { waitFor: (match) => new Promise((ok) => { want = { match, ok }; }), send: (b) => { const w = want; const r = Uint8Array.from(m.ask([...b], 4e8)); w.ok(r.length && w.match(r) ? r : null); } }; }

for (const [kind, def] of UNITS) {
  const T = def._test, one = (o, key) => o.params.find((p) => p.key === key);
  test(`${def.unitName}: who it is, its global settings, its memories`, { skip }, async () => {
    const m = boot(kind), api = connect(m), id = Uint8Array.from(m.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 2e7)); assert.ok(def.identity(id)); assert.deepEqual([...id], [...def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]]);
    const g = await T.globalObj.fetch(api); assert.deepEqual([...g], [...m.rom.subarray(AT[kind].global, AT[kind].global + 256)]);
    for (const p of D.GLOBAL) { const v = { ...p, ...p.dynamic?.(g) }; if (v.options && !v.hidden) assert.ok(v.options.some(([x]) => x === readParam(g, p)), p.key); }
    // every global setting: sent whole, read back the same, and there in the unit's memory
    const d = Uint8Array.from(g); let k = 0; for (const p of D.GLOBAL) { const v = { ...p, ...p.dynamic?.(d) }; if (v.hidden || ['channel', 'inSys', 'pad'].includes(p.key)) continue; writeShown(d, p, v.options ? v.options.at(-1 - (k++ % 2))[0] : 100 - (k++ % 50), api.ctx); }
    T.globalObj.nameField.set(d, 'AZ az 09!~'); const [out] = T.globalObj.sendAll.build(d, api.ctx); assert.equal(def.awaitOnSend(out).ok(Uint8Array.from(m.ask([...out], 4e7))), true);
    assert.deepEqual([...m.mem.subarray(RAM, RAM + 256)], [...d]); assert.deepEqual([...await T.globalObj.fetch(api)], [...d]);
    // the memories: written, read back, called by the unit's own button with all their settings
    const all = Uint8Array.from(d); for (const key of ['load', 'inPc', 'inCc']) writeShown(all, one(T.globalObj, key), 1, api.ctx); m.ask([...T.M.global(0, all)], 4e7);
    for (const n of [0, 3, 7]) {
      const x = D.initMemory(); for (const [key, v] of [['program', T.U.programs.length - 1 - 9 * n], ['scale', T.U.scales.length - 1 - n], ['key', 48 + 3 * n], ['range', n % 6]]) writeShown(x, one(T.program, key), v, api.ctx);
      const [w] = T.program.slots.store(0, n, api.ctx, x); assert.equal(def.awaitOnSend(w).ok(Uint8Array.from(m.ask([...w], 4e7))), true); assert.equal(await T.program.slots.stored(api, 0, n, x), true);
      m.run(3e7); m.takeOut(); m.keys[0] &= ~(1 << n); m.run(1e7); m.keys[0] |= 1 << n; m.run(1e7); const said = m.takeOut().filter((b) => b < 0xf8); assert.deepEqual(said.slice(-8), [...T.select(x[0], 0)].flatMap((b) => [...b]).slice(-8), `button ${n + 1}`);
    }
  });
  test(`${def.unitName}: messages that are not for it are ignored`, { skip }, () => {
    const m = boot(kind), good = [...T.M.globalReq(0)]; assert.ok(m.ask(good, 3e7).length > 200);
    for (const [i, v] of [[1, 0x41], [2, 0x31], [3, 1], [4, 0], [5, 0x72]]) { const b = [...good]; b[i] = v; assert.equal(m.ask(b, 1e7).length, 0, `byte ${i}`); }
    m.eeWrites.length = 0; const short = [...T.M.global(0, D.initGlobal())]; short.splice(100, 8); assert.match(def.refusal(Uint8Array.from(m.ask(short, 3e7))), /refused/); assert.equal(m.eeWrites.length, 0);
  });
  test(`${def.unitName}: the page Play: programs, controllers, loop buttons`, { skip }, () => {
    const m = boot(kind), api = connect(m), d = D.initMemory(), p = one(T.program, 'program');
    // the program that plays: the display names it; here the byte of the unit's memory that follows every choice
    const seen = [40, 127, 128, T.U.programs.length - 1].map((v) => { change(T.program, p, v, d, api.ctx, (b) => api.send([b])); return m.mem.slice(0xffb000, 0xffefc0); }), same = seen[0].findIndex((_, i) => seen.every((s, k) => s[i] === [40, 127, 128, T.U.programs.length - 1][k])); assert.ok(same >= 0, 'the program number stands in its memory');
    const cc = (what, v) => { api.send([[0xb0, D.liveCC(null, what), v]]); return m.mem.slice(0xffb000, 0xffefc0); };
    for (const what of Object.keys(D.LIVE)) { const a = cc(what, 0), b = cc(what, 127); assert.ok(a.some((x, i) => x !== b[i]), what); }
  });
  test(`${def.unitName}: a controller that is Off sends nothing`, { skip }, () => {
    const said = (off) => {
      const m = boot(kind), g = m.rom.slice(AT[kind].global, AT[kind].global + 256); for (const key of off) writeShown(g, one(T.globalObj, key), 128, { channel: 0 }); m.ask([...T.M.global(0, g)], 4e7); m.run(3e7); m.takeOut();
      m.adc[2] = 900; m.run(6e6); m.keys[1] &= ~1; m.run(6e6); m.keys[1] |= 1; m.run(6e6); const out = m.takeOut().filter((b) => b < 0xf8); return [94, 90].map((n) => out.some((b, i) => b === 0xb0 && out[i + 1] === n)); // PROGRAM VOLUME, GATE ARP
    };
    assert.deepEqual([said([]), said(['volume']), said(['arp'])], [[true, true], [false, true], [true, false]]);
  });
  test(`${def.unitName}: a loop goes in and comes back, exactly`, { skip }, async () => {
    const m = boot(kind), io = ioOf(m), t = T.talk(0), n = 9600, wave = Float32Array.from({ length: n }, (_, i) => Math.sin(i / 7) * 0.7);
    assert.equal((await L.readBankHead(io, t, 2)).head, null); const loop = await L.soundLoop({ channels: [wave, wave.map((x) => -x)], rate: 48000 }, 1); await L.writeBank(io, t, 2, loop);
    const back = await L.readBank(io, t, 2), h = L.readHead(back.head); assert.deepEqual([h.frames, h.bpm, h.play, h.beats, h.now, h.level], [n, 300, n, 1, 1, 127]); assert.equal(Buffer.compare(back.data, loop.data), 0);
    const again = L.wavLoop(L.loopWav(back)); assert.equal(Buffer.compare(again.data, back.data), 0); assert.deepEqual([...again.head], [...back.head]);
    for (const [i, b] of back.msgs.entries()) assert.equal(def.awaitOnSend(b).ok(Uint8Array.from(m.ask([...b], 4e8))), true, `message ${i}`);
    const most = L.makeHead(L.MAX_FRAMES, 16); assert.equal(m.ask([...L.bankMessages(t, 0, { head: most, data: new Uint8Array(4) })[0]], 1e8)[6], L.TURN, 'the longest loop'); m.run(1.2e8);
    assert.equal(m.ask([...L.bankMessages(t, 0, { head: L.makeHead(L.MAX_FRAMES + 1, 16), data: new Uint8Array(4) })[0]], 1e8)[6], L.TURN, 'the unit takes a longer one too: the editor must not send it');
    await assert.rejects(L.writeBank(io, t, 0, { head: L.makeHead(L.MAX_FRAMES + 1, 16), data: new Uint8Array(4 * (L.MAX_FRAMES + 2)) }), /does not fit/);
  });
}
