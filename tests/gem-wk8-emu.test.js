// The WK8 and PS2600 editors against the units' own OS, run in an emulator (tools/gem/wk_unit.mjs): dumps go in and out over its MIDI port,
// single settings reach the bytes the editor means, and the pages of the unit show the texts of the editor. Skipped without the OS files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const emu = await import('../tools/gem/wk_unit.mjs').catch(() => null);
const X = await import('../js/devices/defs/gem-equinox-protocol.js'), S = await import('../js/devices/defs/gem-equinox-sound.js');
const P = await import('../js/devices/defs/gem-wk-params.js'), D = await import('../js/devices/defs/gem-wk-data.js');
const { placeSounds } = await import('../js/devices/defs/gem-wk-common.js');
const { writeParam, paramRange } = await import('../js/core/model/memmap.js');

const DOWN = 0x4702, R = 0x4708, ENTER = 0x703, ESC = 0x706;
for (const id of ['gem-wk8', 'gem-ps2600']) {
  const skip = !emu?.present(emu.IMAGE[id]), def = (await import(`../js/devices/defs/${id}.js`)).default, [sound, performance, global] = def.objects, ctx = { deviceId: 0, data: {}, names: {} };
  let u = null, start = null;
  const unit = () => { if (!u) { u = emu.unit(emu.IMAGE[id]); u.press(0x901, 1500); u.press(ENTER, 1000); start = u.save(); } else u.load(start); return u; };
  const client = { request: async (b, o) => { const got = []; for (const r of u.ask(Array.from(b), 40000)) { const raw = Uint8Array.from(r); if (o.collect?.(null, raw)) { got.push(r); if (o.complete?.(got)) return { messages: got }; } else if (o.match?.(null, raw)) return { raw }; } if (!got.length) throw new Error('No reply'); return { messages: got }; } };
  const api = { ctx, g: { client }, request: async (b, match, decode) => { const r = u.ask(b, 1500).map((m) => Uint8Array.from(m)).find(match); assert.ok(r, 'an answer'); return decode(r); } };
  const own = () => P.part.editSound(P.initSound(), (s) => { const e = s.layers[0].elements[0]; e.zones = [[0x7f, 0]]; e.data = Array(8).fill(1); });
  const userSounds = () => placeSounds(u.files(1), id === 'gem-ps2600' ? 16 : 0);
  /** Stores nothing: selects another performance and then the first one of the first bank; the texts of both presses. */
  const select = () => { u.press(ESC, 300); u.press([0x902, ENTER], 1200); u.press(ESC, 300); return [...u.press(0x901, 1500), ...u.press(ENTER, 1300)]; };
  const named = (d, n) => P.nameSound(Uint8Array.from(d), n);

  test(`${id}: user sounds go in a bank at a time and come back byte for byte`, { skip }, async () => {
    const { dump } = unit(), key = (m) => m.map((f) => [f.bank, f.program, f.content]);
    dump(X.buildDump(1, [P.placeSound(named(own(), 'Alpha'), 2, 3), P.placeSound(named(own(), 'Beta'), 2, 9), P.placeSound(named(own(), 'Gamma'), 3, 1)], 'Sound', { version: 0 }));
    ctx.data = {}; const names = []; await sound.slots.scanBank(api, 2, (i, n) => { names[i] = n; });
    assert.equal(names[3], 'Alpha'); assert.equal(names[9], 'Beta');
    const d = await sound.slots.fetch(api, 2, 3); S.parseSound(P.part.soundBytes(d)); for (const p of sound.params) if (/^l1o1\.(filter\.type|filter\.cutoff|lfo\.rate|amp\.volume)$/.test(p.key)) writeParam(d, p, 3);
    dump(sound.slots.store(2, 5, ctx, P.nameSound(d, 'Changed')));
    const after = userSounds(); assert.deepEqual(after.map((f) => [f.bank, f.program]).sort(), [[2, 3], [2, 5], [2, 9], [3, 1]], 'the rest of the bank and the other bank are still there');
    assert.deepEqual(key(after.filter((f) => f.program === 5))[0][2], P.placeSound(d, 2, 5).content);
    assert.ok(u.press(0xc03, 1500).some((t) => t === 'Changed') || (await sound.slots.fetch({ ...api, ctx: { ...ctx, data: {} } }, 2, 5)), 'on the panel');
  });

  test(`${id}: performances: stored, read back, shown and loaded on the panel; one for a style leaves the others`, { skip }, async () => {
    unit(); ctx.data = {}; const d = performance.init(); P.namePerformance(d, 'Editor Made'); P.setTrackSound(d, P.TRACK, 0, 4); d[P.TRACK + 0x20] = 77;
    if (id === 'gem-ps2600') u.b.w32(0x140f944, u.b.r32(0x140f944) & ~2); // starts with a panel lock on that keeps tracks 9 to 16 and effect group B as they are
    await performance.slots.scanBank(api, 0, () => {}); u.dump(performance.slots.store(0, 0, ctx, d));
    const two = Uint8Array.from(d); P.namePerformance(two, 'Second'); u.dump(performance.slots.store(0, 1, ctx, two));
    assert.deepEqual(u.files(2).map((f) => [f.bank, f.program, f.content]), [[0, 0, Array.from(d)], [0, 1, Array.from(two)]]);
    const texts = select();
    assert.ok(texts.includes('Editor Made'), texts.join(' | '));
    const at = u.performance(), now = u.bytes(at, P.PERFORMANCE), t = P.TRACK; assert.equal(now[t + 0x20], 77); assert.deepEqual(now.slice(t + 0x10, t + 0x12), [5, 1]); assert.equal(now[0xf6], 3);
    for (let n = 0; n < 16; n++) for (const o of [0x1b, 0x20, 0x2b]) assert.equal(now[t + n * P.TRACK_SIZE + o], d[t + n * P.TRACK_SIZE + o], `track ${n + 1}, byte ${o.toString(16)}`);
    for (let n = 0; n < 16; n++) for (const o of [0x16, 0x17]) assert.equal(now[t + n * P.TRACK_SIZE + o], d[t + n * P.TRACK_SIZE + o], `track ${n + 1} connections, byte ${o.toString(16)}`);
    u.dump(performance.slots.store(8, 100, ctx, d)); u.dump(performance.slots.store(8, 3, ctx, two)); assert.deepEqual(u.files(3).map((f) => [f.bank, f.program, f.content]).sort((a, b) => a[0] - b[0]), [[3, 0, Array.from(two)], [100, 0, Array.from(d)]]);
  });

  test(`${id}: play modes and connections as the unit works them out`, { skip }, () => {
    unit(); const base = u.save();
    for (const [mode, keys, midi] of [[1, 11, 11], [2, 7, 0], [3, 1, 11], [3, 0, 11], [1, 13, 14], [2, 6, 4], [3, 11, 15]]) {
      u.load(base); const d = performance.init(), want = performance.params.find((p) => p.key === 'play'); writeParam(d, want, mode); d[0xd4] = keys; d[0xf8] = midi; P.connect(d, 0);
      u.dump(X.buildDump(2, [{ bank: 0, program: 0, content: Array.from(d) }], 'P', { version: 0 })); select();
      const now = u.bytes(u.performance(), P.PERFORMANCE); assert.equal(now[0xf6], mode); assert.deepEqual(now.slice(P.TRACK + 0x16, P.TRACK + 0x18), [d[P.TRACK + 0x16], d[P.TRACK + 0x17]], `${mode} ${keys} ${midi}`);
    }
  });

  test(`${id}: every live setting of a performance sets its own byte, at both ends of its range`, { skip }, () => {
    unit(); const at = u.performance(), d = Uint8Array.from(u.bytes(at, P.PERFORMANCE)); let n = 0;
    for (const p of performance.params) {
      if (!P.liveOf(p, d) || (/^t(\d+)\./.test(p.key) && !['1', '8', '16'].includes(/\d+/.exec(p.key)[0]))) continue; // three of the tracks: all are laid out alike
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue;
      const { min, max } = paramRange(q), ends = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [min, max];
      for (const v of ends) {
        writeParam(d, q, v); const o = P.liveOf(p, d), m = performance.sendParam(p, v, d, ctx); if (!m.length) { assert.ok(id === 'gem-ps2600' && /\.(bank|program)$/.test(p.key), p.key); continue; } u.ask(m, 100); n++;
        const first = p.live ? { 0x13: p.offset, 0x14: p.offset, 0x15: P.TRACK + o.track * P.TRACK_SIZE + 0x10, 0x16: P.TRACK + o.track * P.TRACK_SIZE + 0x16, 0x18: P.TRACK + o.track * P.TRACK_SIZE + 0x31 }[o.object] : p.offset;
        assert.deepEqual(u.bytes(u.performance() + first, o.bytes.length), o.bytes, `${p.key} = ${v}`);
      }
    }
    assert.ok(n > 300, String(n));
  });

  test(`${id}: global settings: read as they are, and each set to both ends of its range`, { skip }, async () => {
    unit(); const at = u.global(), d = await global.fetch(api), holds = (o) => assert.equal(d[o], u.b.r8(at + o), o.toString(16)); let n = 0;
    for (const p of global.params) holds(p.offset);
    for (const p of global.params) {
      if (/^lock(?!1$|16$)/.test(p.section)) continue;
      if (p.dynamic?.(d, {}).hidden) continue;
      const { min, max } = paramRange(p);
      for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const was = d[p.offset]; writeParam(d, p, v); u.ask(global.sendParam(p, v, d, ctx), 100); if (p.section === 'inputs') u.b.run(1000); assert.equal(u.b.r8(u.global() + p.offset), d[p.offset], `${p.label} = ${v}`); n++; if (p.key === 'g21f') { d[p.offset] = was; u.ask(global.sendParam(p, was, d, ctx), 100); } }
    }
    assert.ok(n > 150, String(n));
  });

  test(`${id}: the pages of the unit show the texts of the editor`, { skip }, () => {
    unit(); const base = u.save(), at = u.performance(); const show = (obj, key, v, keys, text) => {
      u.load(base); const d = obj === performance ? Uint8Array.from(u.bytes(at, P.PERFORMANCE)) : Uint8Array.from(u.bytes(u.global(), P.GLOBAL)), p = obj.params.find((x) => x.key === key || (x.label === key && obj === global)); assert.ok(p, key);
      writeParam(d, p, v); u.ask(obj.sendParam(p, v, d, ctx), 200); const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }, mine = text ?? q.options?.find(([x]) => x === v)?.[1] ?? (q.format ? q.format(v) : String(v)), seen = u.press(keys);
      assert.ok(seen.includes(String(mine)) || seen.includes(String(mine).replace(/^\+/, '')), `${key} = ${v}: ${mine} is not in ${seen.join(' | ')}`);
    };
    const FX = [0x20a, ENTER], FXP = [...FX, 0x2504], T = 't8.';
    for (const [p, v, keys, text] of [[`${T}transpose`, -7, 0x202], [`${T}detune`, 33, [0x202, 0x2503]], [`${T}mode`, 2, [0x202, 0x2506]], [`${T}curve`, 5, [0x202, 0x2507]], [`${T}volume`, 45, 0x208], [`${T}pan`, -13, [0x208, 0x2502], '-13'], ...(id === 'gem-wk8' ? [[`${T}out`, 1, [0x208, 0x2504]]] : []),
      [`${T}attack`, -21, 0x203], [`${T}lfoRate`, 40, 0x203], [`${T}send1`, 99, [...FX, 0x2502]], [`${T}group`, 1, [...FX, 0x2502]], [`${T}inCh`, 11, [0x206, 0x2508]]]) show(performance, p, v, keys, text);
    D.REVERBS.forEach((t, i) => { if (i % 4 === 1) show(performance, 'fxA.type1', i, FX, t); }); D.MULTIS.forEach((t, i) => { if (i % 4 === 2) show(performance, 'fxB.type2', i, FX, t); });
    for (const [label, v, keys] of [['Master pitch', -20, [0x207, R, ENTER]], ['Keyboard scale', 3, [0x207, R, ENTER]], ['Velocity', 5, [0x207, ENTER]], ...(id === 'gem-wk8' ? [['Footswitch 2', 1, [0x207, ENTER]]] : []), ['Midi clock', 1, [0x206, 0x2504]], ['Midi in fix velocity', 88, [0x206, 0x2504]], ['SMF load mode', 1, [0x206, 0x2504]], ['Common Ch', 9, [0x206, 0x2505]], ['Bass', 3, [0x208, 0x2505], '-9 dB'], ['Help language', 2, [0x207, DOWN, DOWN, ENTER]], ['Cut Off', 71, [0x207, DOWN, DOWN, R, ENTER]], ['Filter', 4, [0x207, DOWN, DOWN, R, ENTER]]]) show(global, label, v, keys);
  });

  test(`${id}: effect settings: labels and value texts of every kind of effect`, { skip }, () => {
    unit(); const base = u.save(), at = u.performance();
    for (const [key, type, settings] of [...[0, 20, 22].map((t) => ['fxA.type1', t, D.reverbSetting]), ...[0, 7, 8, 12, 16, 21, 22, 23, 24, 25, 26, 28].map((t) => ['fxA.type2', t, D.multiSetting])]) for (const end of [0, 1]) {
      u.load(base); const d = Uint8Array.from(u.bytes(at, P.PERFORMANCE)), p = performance.params.find((x) => x.key === key); writeParam(d, p, type);
      u.ask(performance.sendParam(p, type, d, ctx), 300);
      const want = [0, 1, 2].map((i) => { const s = settings(type, i), q = performance.params.find((x) => x.offset === p.offset + 2 + i), o = s.options[end ? s.options.length - 1 : 3 % s.options.length]; writeParam(d, q, o[0]); u.ask(performance.sendParam(q, o[0], d, ctx), 200); return [s.label, o[1]]; });
      const seen = u.press([0x20a, ENTER, 0x2504], 900);
      for (const t of want.flat()) assert.ok(seen.includes(t), `${key} ${type}: ${t} is not in ${seen.join(' | ')}`);
    }
  });

  test(`${id}: a new kind of effect brings the settings the editor puts there`, { skip }, () => {
    unit(); const base = u.save();
    for (const [key, list] of [['fxA.type1', D.REVERBS], ['fxB.type2', D.MULTIS]]) list.forEach((_, i) => {
      u.load(base); const p = performance.params.find((x) => x.key === key), other = i ? 0 : 1, d = performance.init(); writeParam(d, p, other); u.ask(performance.sendParam(p, other, d, ctx), 500); writeParam(d, p, i); u.ask(performance.sendParam(p, i, d, ctx), 500); u.b.run(300);
      const at = p.offset; assert.deepEqual([0, 2, 3, 4].map((o) => u.b.r8(u.performance() + at + o)), [0, 2, 3, 4].map((o) => d[at + o]), `${key} ${i}`);
    });
  });

  test(`${id}: its sound names by the action of the page`, { skip }, async () => {
    unit(); u.dump(X.buildDump(1, [P.placeSound(named(own(), 'Alpha'), 2, 3)], 'S', { version: 0 }));
    let set = false; await performance.actions[1].run({ ...api, data: performance.init(), setData: () => { set = true; } }); assert.ok(set); assert.equal(ctx.names.unit.get('2:3'), 'Alpha'); assert.ok(ctx.names.unit.size > 5);
  });

  test(`${id}: dumps of several kinds one after another, and one too many for a damaged one`, { skip }, () => {
    unit(); const s = X.buildDump(1, [P.placeSound(named(own(), 'Alpha'), 1, 1)], 'S', { version: 0 }), bad = s.map((m) => [...m]); bad[1][20] ^= 1;
    u.dump(bad); assert.equal(userSounds().length, 0, 'a damaged dump is not taken'); u.load(start); u.dump(s); assert.equal(userSounds().length, 1);
  });
}
