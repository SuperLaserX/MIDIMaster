// The GEM WK2 family's editor against the operating systems themselves, run in an emulator (tools/gem/wk2_board.mjs). Skipped without the firmware
// (z:/firmwares/GEM) or the tool. The expected values are what the operating system keeps, not what the editor thinks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/gem-wk2-protocol.js';
import * as P from '../js/devices/defs/gem-wk2-params.js';
import * as D from '../js/devices/defs/gem-wk2-data.js';
import { applyHeard } from '../js/devices/defs/gem-wk2-common.js';

const board = await import('../tools/gem/wk2_board.mjs').catch(() => null);
const FILES = { hd: 'gem-wk2', ma: 'gem-wk2', '2k': 'gem-wk2000', w1: 'gem-wk1' };
const AT = { hd: 0x5826, ma: 0x5826, '2k': 0x5804, w1: 0x57d4 }; // the performance that plays
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const TONE_AT = { hd: 0x5f94, ma: 0x5f94, '2k': 0x5f9b, w1: 0x5f6b }; // tone settings of track 1: cutoff; the rest in TONE_ORDER steps of 16
const KEYBOARD = { hd: 0x5e05, ma: 0x5e05, '2k': 0x5e0c, w1: 0x5ddc }; // bits 5, 6, 7: Lower, Upper 2, Upper 1 are on. One that is off takes no controllers
const TONE_STEP = { cutoff: 0, resonance: 1, attack: -3, decay: -2, release: -1, vibRate: 2, vibDepth: 3, vibDelay: 4 };

for (const unit of Object.keys(FILES)) {
  test(`${unit}: the operating system takes and sends what the editor says`, { skip: !board?.present(unit) && 'no firmware', timeout: 600000 }, async () => {
    const def = (await import(`../js/devices/defs/${FILES[unit]}.js`)).default, perf = def.objects[0], b = new board.Board(unit), L = AT[unit]; b.run(24000);
    const ctx = { channel: 15, data: {} }; // Common on channel 16
    const common = () => b.w(L + 0x12c, 15), rd = (a, n) => Uint8Array.from(upTo(n), (i) => b.r(a + i)), record = () => rd(L, 0x200);
    const name = () => String.fromCharCode(...rd(L + 0x100, 8)).trimEnd();
    /** Sends as the app does: the cable's speed, then the pause of gapAfter. */
    const send = (msgs) => { let pause = 0; for (const m of msgs) { b.in.push(...m); const gap = def.gapAfter(m, ctx); b.run(m.length * 0.32 + gap); pause = Math.max(pause, gap); } b.run(200); };
    const fine = (t) => b.r(L + 0x1d0 + t), tone = (key, t) => { const v = b.r(TONE_AT[unit] + 16 * TONE_STEP[key] + t); return v > 127 ? v - 256 : v; };
    const heardMsgs = (o) => { const r = []; let c = null; for (const x of o) { if (x >= 0xf8) continue; if (x & 0x80) c = [x]; else c = c?.length ? [...c, x] : null; if (c && c.length === ((c[0] & 0xf0) === 0xc0 ? 2 : 3)) { r.push(c); c = [c[0]]; } } return r; };

    // 1. what it sends for a performance is what it plays, for a spread of performances
    let settings = 0;
    for (const n of [0, 1, 3, 20, 41, 62]) {
      common(); b.run(1500); b.out.length = 0; send(X.select(15, 48, n)); b.run(2200);
      const d = P.init(), take = X.listener(), real = record(); let count = 0; for (const t of upTo(16)) d[16 * t + 9] = real[16 * t + 9];
      for (const m of heardMsgs(b.out)) { const x = take(m); if (x && applyHeard(d, x)) count++; }
      assert.ok(count >= 16 * 7, `performance ${n + 1}: ${count} settings heard`);
      for (const t of upTo(16)) for (const [o, mask] of [[1, 255], [2, 255], [3, 15], [4, 255], [7, 255], [8, 15], [10, 255]]) { assert.equal(d[16 * t + o] & mask, real[16 * t + o] & mask, `performance ${n + 1}, track ${t + 1}, byte ${o}`); settings++; }
    }

    // 2. a whole send of values that touch every range; the stored performances stay as they are
    const stored = () => [0x3d, 0x3e].map((n) => Buffer.from(b.page(n)).toString('latin1')).join(''), kept = stored();
    const same = (d, what) => {
      const real = record();
      for (const t of upTo(16)) {
        const at = 16 * t; for (const [o, mask] of [[1, 255], [2, 255], [3, 15], [4, 255], [7, 255], [8, 15], [10, 255]]) assert.equal(real[at + o] & mask, d[at + o] & mask, `${what}: track ${t + 1}, byte ${o}`);
        assert.equal(fine(t), d[P.FINE + t], `${what}: fine tuning ${t + 1}`);
        P.TONES.forEach(([key, , , step], k) => { if (key !== 'attack') assert.equal(tone(key, t), Math.trunc((d[P.toneAt(k, t)] - 64) / step), `${what}: ${key} ${t + 1}`); });
      }
      assert.equal(real[P.FX] & 127, d[P.FX] & 127, `${what}: effect type`); assert.equal(real[P.REVERB] & 127, d[P.REVERB] & 127, `${what}: reverb type`); assert.equal(real[P.REVERB + 2], d[P.REVERB + 2], `${what}: reverb time`);
      if ((d[P.FX] & 127) !== D.ROTARY) for (const w of [2, 3]) assert.equal(real[P.FX + w], d[P.FX + w], `${what}: effect ${D.EFFECTS[d[P.FX] & 127].name}, setting ${w - 1}`);
    };
    const keyboard = (on) => b.w(KEYBOARD[unit], (b.r(KEYBOARD[unit]) & 0x1f) | (on ? 0xe0 : 0));
    for (const [t, bit] of [[5, 0x20], [6, 0x40]]) { keyboard(false); const v = b.r(L + 16 * t + 1); send([X.cc(b.r(L + 16 * t + 9) & 31, 7, v ^ 1)]); assert.equal(b.r(L + 16 * t + 1), v, 'a part that is off'); b.w(KEYBOARD[unit], bit); send([X.cc(b.r(L + 16 * t + 9) & 31, 7, v ^ 1)]); assert.equal(b.r(L + 16 * t + 1), v ^ 1, 'a part that is on'); }
    for (const round of upTo(4)) {
      common(); keyboard(true); const d = P.init(); let seed = 7 + round; const dice = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
      for (const t of upTo(16)) d[16 * t + 9] = b.r(L + 16 * t + 9);
      for (const p0 of P.PARAMS) {
        if (/channel/.test(p0.key)) continue; const p = { ...p0, ...(p0.dynamic?.(d, ctx) ?? {}) }; if (p.hidden) continue;
        const v = p.options ? p.options[round === 0 ? 0 : round === 1 ? p.options.length - 1 : dice(p.options.length)][0] : round === 0 ? p.min : round === 1 ? p.max : p.min + dice(p.max - p.min + 1);
        if (p.set) p.set(d, v); else d[p.offset] = v & 255;
      }
      send(perf.sendAll.build(d, ctx)); same(d, `whole send ${round + 1}`);
    }
    assert.equal(stored(), kept, 'the stored performances changed');

    // 3. every effect and reverb type by itself, with every step it offers at both ends
    const d = P.init(); for (const t of upTo(16)) d[16 * t + 9] = b.r(L + 16 * t + 9); common();
    const change = (key, v) => { const p = P.PARAMS.find((x) => x.key === key); if (p.set) p.set(d, v); else d[p.offset] = v & 255; send(perf.sendParam(p, v, d, ctx)); };
    for (const i of upTo(22)) {
      change('effectType', i); assert.equal(b.r(L + P.FX), 0x80 | i, D.EFFECTS[i].name);
      if (i !== D.ROTARY) { assert.deepEqual([...rd(L + P.FX + 2, 2)], D.EFFECTS[i].start, `${D.EFFECTS[i].name} starts`); for (const w of [0, 1]) for (const v of [0, D.effectSteps(i, w).length - 1]) { change(w ? 'effectB' : 'effectA', v); assert.equal(b.r(L + P.FX + 2 + w), d[P.FX + 2 + w], `${D.EFFECTS[i].name}, setting ${w + 1}, step ${v}`); } }
      change('reverbType', i); assert.equal(b.r(L + P.REVERB), 0x80 | i, D.REVERBS[i].name); assert.equal(b.r(L + P.REVERB + 2), D.REVERBS[i].time, `${D.REVERBS[i].name} starts`);
      for (const v of upTo(D.reverbSteps(i).length)) { change('reverbTime', v); assert.equal(b.r(L + P.REVERB + 2), d[P.REVERB + 2], `${D.REVERBS[i].name}, time ${v}`); }
    }
    // 4. every kit on the Drum track, every sound on another one
    for (const [kit] of D.KITS) { change('t0.kit', kit); assert.equal((b.r(L + 3) & 15) * 128 + b.r(L + 4), kit, `kit ${kit}`); }
    if (unit === 'hd') for (const [bank, x] of D.BANKS) for (const p of x.names.keys()) { change('t7.bank', bank); change('t7.sound', p); assert.deepEqual([b.r(L + 0x73) & 15, b.r(L + 0x74)], [bank, p]); }

    // 5. the drum notes, the switches, styles, the master settings
    const drums = def.objects[1], notes = drums.init(), page = (n) => b.page(3)[n - 0xc000]; ctx.data.performance = d;
    for (const n of [27, 36, 60, 87]) {
      const at = 0xc159 + 8 * n, put = (key, v) => { const p = drums.params.find((x) => x.key === `n${n}.${key}`); if (p.set) p.set(notes, v); else notes[p.offset] = v; send(drums.sendParam(p, v, notes, ctx)); };
      for (const v of [0, 127]) { put('pitch', v); assert.equal(page(at + 4), 2 * v); } for (const v of [1, 63]) { put('pan', v); assert.equal(page(at + 1), v); } put('reverb', 7); put('effect', 5); assert.equal(page(at + 2), 0x57);
      put('level', 0); const quiet = page(at); put('level', 127); assert.ok(page(at) === 0 && quiet > 0, 'the level is an attenuation');
    }
    const styles = def.objects[2], master = def.objects[3], by = (o, key) => o.params.find((p) => p.key === key);
    for (const v of [0, 9, 95]) { common(); send(by(styles, 'style').send(v, ctx)); assert.equal(b.r(L + 0x126), v, `style ${v}`); }
    common(); for (const v of [1, 0]) { send([by(styles, 'harmony').send(v, ctx)]); assert.equal(b.r(L + 0x12a) >> 7, v, 'harmony'); }
    const before = b.r(L + 0x12c); assert.equal(before, 15);
    const pick = (n) => { common(); send(X.select(15, 48, n)); return [b.r(L + 0x126), b.r(L + 0x124)]; }, flip = (key, v) => { common(); send([by(styles, key).send(v, ctx)]); };
    const free = [pick(0), pick(3)]; assert.notDeepEqual(free[0], free[1]); pick(0); flip('styleLock', 1); assert.equal(pick(3)[0], free[0][0], 'style lock'); flip('styleLock', 0);
    pick(0); flip('tempoLock', 1); assert.deepEqual(pick(3), [free[1][0], free[0][1]], 'tempo lock'); flip('tempoLock', 0); assert.deepEqual(pick(3), free[1]);
    common(); change('effectType', D.ROTARY); flip('rotary', 1); const fast = b.r(L + 0x10b); flip('rotary', 0); assert.notEqual(b.r(L + 0x10b), fast, 'rotary');
    for (const [label, by1] of [['Tempo +', 1], ['Tempo -', -1]]) { const t = b.r(L + 0x124); common(); styles.actions.find((a) => a.label === label).run({ ctx, send: (m) => send([m]) }); assert.equal(b.r(L + 0x124) - t, by1, label); }
    for (const [key, cell, of] of [['tune', 0x7fa9, (v) => (v - 64) & 255], ['transpose', 0x7fa8, (v) => (v - 24) & 255], ['reverbLevel', 0x7f9b, (v) => v], ['effectLevel', 0x7f9c, (v) => v]]) for (const v of [by(master, key).min, by(master, key).max]) { send([by(master, key).send(v)]); assert.equal(b.r(cell), of(v), `${key} ${v}`); }

    // 6. a dump, played in, does nothing: the editor never sends one
    const was = stored(); send(X.buildDump(new Uint8Array(0x400).fill(0x22))); b.run(3000); assert.equal(stored(), was);
    assert.ok(name().length && settings === 6 * 16 * 7);
  });
}
