// The Generalmusic S2R editor against the unit's own operating system (MIOS 2.0), run in tools/gem/s2r_board.mjs: everything the editor reads, changes
// and stores goes through the real receiver, at the pace the editor keeps. Slow; skipped where the tools or the ROMs are not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const at = new URL('../tools/gem/s2r_board.mjs', import.meta.url), board = existsSync(at) ? await import(at) : null, skip = board?.present() ? false : 'the S2R ROMs are not here';
const def = (await import('../js/devices/defs/gem-s2r.js')).default;
const X = await import('../js/devices/defs/gem-s2r-protocol.js');
const P = await import('../js/devices/defs/gem-s2r-params.js');
const D = await import('../js/devices/defs/gem-s2r-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js');
const { Emitter } = await import('../js/core/emitter.js');
const [performance, sound, kit, effect1, effect2, general, scale] = def.objects;
const by = (o, k) => o.params.find((p) => p.key === k), upTo = (n) => Array.from({ length: n }, (_, i) => i), hex = (m) => Array.from(m, (v) => v.toString(16).padStart(2, '0')).join(' ');

/** The unit behind a client: a message, its pause (def.gapAfter), and our words to its packets. */
function connect() {
  const b = new board.Board(), ctx = { deviceId: 0, data: {}, names: {} }, errors = []; b.quiet = true; b.hooks.set(0x401190, (c) => errors.push(b.text(b.r32(c.a[7] + 4)))); b.run(12000); b.out.length = 0;
  let part = null; const listen = (got) => { for (const v of b.out.splice(0)) { if (v === 0xf0) part = [v]; else if (part && (v < 0x80 || v === 0xf7)) { part.push(v); if (v === 0xf7) { got.push(Uint8Array.from(part)); part = null; } } } };
  const send = (m, wait = def.gapAfter(m, ctx)) => {
    const got = []; let seen = 0; b.in.push(...m); const ask = def.isRequest(Uint8Array.from(m)), least = m.length * 0.32 + wait;
    for (let t = 0; t < 8000 && (t < least || b.in.length || (ask && got.every((r) => r[3] === X.CMD.wait || (r[3] !== X.CMD.end && r[3] !== X.CMD.error && X.stepOf(r).group !== X.LIVE)))); t += 2) { b.run(2); listen(got); for (; seen < got.length; seen++) { const a = def.answer(got[seen], ctx); if (a) b.in.push(...a); } }
    if (ask && X.parseLive(m) === null) b.run(100); // the editor's own rest after a file
    return got;
  };
  const client = { send: async (m) => { send(m); }, request: async (m, o) => { const got = []; let one = null; for (const r of send(m)) { if (o.collect?.(null, r)) got.push(r); else if (!o.collect && !one && o.match?.(null, r)) one = { raw: r }; } if (one) return one; if (!got.length) throw new Error(`no answer to ${hex(m).slice(0, 60)}`); return got; } };
  const all = (l) => { const list = Array.isArray(l?.[0]) ? l : l?.length ? [l] : [], out = []; for (const m of list) out.push(...send(m).map((r) => r[3])); return out; };
  return { b, ctx, errors, send, all, api: { ctx, g: { client }, send: all, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.options[1].value])) } };
}
/** The user sounds that the panel makes: a sound and a kit saved once, as the editor asks for. */
const key = (u, k, ms = 1200) => { u.b.in.push(...X.frame(0x50, 0, 0x17, (k >> 8) & 127, k & 127)); u.b.run(ms); }, dial = (u, n, ms = 300) => key(u, n & 127, ms), quietly = (u) => { u.b.out.length = 0; };
/** Where two objects differ: offset, first, second. */
const apart = (a, b, skip = []) => Array.from(a).flatMap((v, i) => (v === b[i] || skip.includes(i) ? [] : [`${i.toString(16)}: ${v.toString(16)} ${b[i]?.toString(16)}`])), same = (a, b, what = 'the same bytes', skip = []) => assert.deepEqual(apart(a, b, skip), [], what);
/** Bytes of a track that are the unit's: the date of its sound, and what kind of sound it is. */
const OWN = upTo(16).flatMap((n) => [0x0e, 0x0f, 0x10, 0x11, 0x14, 0x1a].map((o) => P.TRACK + n * P.TRACK_SIZE + o));
/** The names of a performance and its bank: the unit takes them with a file only. */
const NAMES = upTo(11).flatMap((i) => [0x56 + i, 0x66 + i]);
const REFUSED = [X.CMD.end, X.CMD.error];

test('S2R: the editor against the operating system', { skip }, async (t) => {
  const u = connect(), { ctx, api, all } = u, names = async (o, bank) => { const l = []; await o.slots.scanBank(api, bank, (i, n) => { l[i] = n; }); return l; };
  const bank = (n, name) => { const d = P.initPerformance(); P.namePerformance(d, name); const f = X.buildFile(0, { kind: 7, bank: n, program: 0, name: `${name.padEnd(10)}1`, folder: `BANK${n + 1}     ${n + 1}`, content: P.performanceToFile(d) }); return all(f); };
  await t.test('two banks to work in', async () => { bank(0, 'P-ONE'); bank(1, 'P-TWO'); all(X.selectPerformance(0, 0, 0)); assert.deepEqual((await names(performance, 0)).slice(0, 2), ['P-ONE', '']); assert.deepEqual((await names(performance, 1)).slice(0, 2), ['P-TWO', '']); });

  await t.test('performance: read, every setting changed alone, whole send', async () => {
    const d = await performance.fetch(api); assert.equal(P.performanceName(d), 'P-ONE'); assert.equal(d[P.COUNT], 16); assert.deepEqual(P.performanceToFile(d).length, 1416);
        for (const n of [0, 6]) for (const p of performance.params.filter((q) => q.section === P.trackSection(n) || (!n && q.section === 'common'))) {
      if (/\.used$/.test(p.key)) continue; const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }; if (q.hidden) continue;
      const l = q.options?.map(([v]) => v), v = l ? l[(n + 1) % l.length] : q.max; if (/family|sound|effect[12]$/.test(p.key) && n) continue; writeParam(d, p, v); all(performance.sendParam(p, v, d, ctx));
    }
    same(await performance.fetch(api), d, 'one by one', OWN); const x = P.initPerformance(); P.namePerformance(x, 'SENT'); x[P.TRACK + 0x1c] = 66; all(performance.sendAll.build(x, ctx)); same(await performance.fetch(api), x, 'whole', [...OWN, ...NAMES]);
  });

  await t.test('performance: stored, read back; the track that was missing is made', async () => {
    const d = P.initPerformance(); P.namePerformance(d, 'STORED'); for (const n of [3, 15]) writeParam(d, by(performance, `t${n + 1}.used`), 0); d[P.TRACK + 0x1c] = 55;
    const r = all(performance.slots.store(0, 4, ctx, d)); assert.equal(r.at(-1), X.CMD.ack); assert.ok(await performance.slots.stored(api, 0, 4, d)); same(await performance.slots.fetch(api, 0, 4), d);
    const now = await performance.fetch(api); assert.equal(P.performanceName(now), 'STORED'); assert.equal(now[P.COUNT], 14); assert.ok(!P.usesTrack(now, 3));
    const p = by(performance, 't4.used'); writeParam(now, p, 1); all(performance.sendParam(p, 1, now, ctx)); assert.ok(P.usesTrack(await performance.fetch(api), 3)); await assert.rejects(performance.slots.fetch(api, 0, 8), /no performance/);
    same(await performance.slots.fetch(api, 0, 4), d, 'live changes stay out of the stored one'); all(performance.slots.store(0, 0, ctx, d)); assert.equal((await names(performance, 0))[0], 'STORED');
  });

  await t.test('sound list and a sound of the ROM; a user sound and a user kit made on the panel', async () => {
    const l = await names(sound, 0); assert.equal(l[1], 'Env_Piano'); const strings = P.slotOf(48, 0), d = await sound.slots.fetch(api, strings.bank, strings.slot); assert.equal(P.soundName(d), 'Strings_1');
    await sound.slots.fetch(api, 0, 0); all(X.command(0, 3, 0, 0, 8)); for (const k of '203 a03 a02 d-7 703 501 502 d1 d1 504 703 703'.split(' ')) k[0] === 'd' ? dial(u, +k.slice(1)) : key(u, parseInt(k, 16)); u.b.run(3000); quietly(u);
  });
  const users = async (isKit) => { const f = X.readFiles(u.send(X.askFile(0, 2))).find((x) => x.whole), out = []; for (let i = 6; i + 18 <= f.content.length; i += 18) { const e = f.content.slice(i, i + 18); if (P.isUser(e[10]) && P.isKit(e[10]) === isKit) out.push(e); } return out; };

  await t.test('sound: changed by pieces, every structure, stored', async () => {
    const [e] = await users(false); assert.ok(e, 'a user sound'); const { bank: b, slot } = P.slotOf(e[12] - 1, e[13] - 1); await names(sound, b); const d = await sound.slots.fetch(api, b, slot), refused = [];
    const change = (k, v) => { const p = by(sound, k); writeParam(d, p, v); const r = all(sound.sendParam(p, v, d, ctx)); if (r.some((c) => REFUSED.includes(c))) refused.push(k); };
    for (const kind of [3, 0, 2, 0]) { change('structure', kind); assert.equal((await sound.fetch(api))[0x13], kind); for (const p of sound.params) { if (p.key === 'structure') continue; const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }; if (q.hidden || /^wave/.test(p.key)) continue; const v = q.options ? q.options[Math.min(1, q.options.length - 1)][0] : Math.round((q.min + q.max) / 2) + 1; change(p.key, Math.min(v, q.max ?? v)); } change('wave', 16); { const got = await sound.fetch(api); assert.ok(P.sameSound(got, d), `structure ${kind}: ${apart(got, d)}`); } }
    assert.deepEqual(refused, []); const r = all(sound.slots.store(b, slot, ctx, d)); assert.ok(!r.some((c) => REFUSED.includes(c)), hex(r)); assert.ok(await sound.slots.stored(api, b, slot, d));
    change('volume', 11); all(X.command(0, 3, 0, 0, 8)); assert.ok(await sound.slots.stored(api, b, slot, d) === false, 'a live change is not kept');
    for (const kind of [2, 3]) { change('structure', kind); all(sound.slots.store(b, slot, ctx, d)); assert.ok(await sound.slots.stored(api, b, slot, d), `stored structure ${kind}`); }
    const x = sound.fromCommon({ kind: 'patch', name: 'Saws', osc: [{ wave: 'saw' }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.3, env: { attack: 0.2, decay: 0.3, sustain: 0.5, release: 0.4 }, envDepth: 0.5 }, amp: { env: { attack: 0.1, decay: 0.5, sustain: 0.4, release: 0.2 } } }).data; all(sound.slots.store(b, slot, ctx, x)); assert.ok(await sound.slots.stored(api, b, slot, x), 'a sound from elsewhere');
  });

  for (const [k, o] of [effect1, effect2].entries()) await t.test(`${o.label}: every kind and its values, stored, read back`, async () => {
    const d = await o.fetch(api); for (const i of upTo(16)) { const p = by(o, 'type'); writeParam(d, p, 16 * k + i); all(o.sendParam(p, 0, d, ctx)); for (const q of o.params.slice(1)) { const x = { ...q, ...q.dynamic(d) }; if (x.hidden) continue; writeParam(d, x, x.max); all(o.sendParam(q, x.max, d, ctx)); } const m = X.parseLive(u.send(X.askLive(0, 9, 5 + 2 * k)).find((r) => r[3] === 4)); assert.deepEqual(m.data.slice(0, 16), Array.from(d.slice(0x14)), D.EFFECT_TYPES[16 * k + i]); }
    const was = o.slots.fetch(api, 0, 5).catch(() => null); await was; P.putName(d, 0, 'MyEffect'); await names(o, 0); const r = all(o.slots.store(0, 5, ctx, d)); assert.ok(!r.some((c) => REFUSED.includes(c)), hex(r)); assert.ok(await o.slots.stored(api, 0, 5, d)); assert.equal((await names(o, 0))[5], 'MyEffect');
    await o.slots.scanBank(api, 0, () => {}); const free = (await names(o, 0)).findIndex((n) => !n); if (free >= 0) { P.putName(d, 0, 'FreePlace'); all(o.slots.store(0, free, ctx, d)); assert.ok(await o.slots.stored(api, 0, free, d), 'an empty place'); }
  });

  await t.test('general settings and scale: set, kept by Memorize, a user scale saved', async () => {
    const d = await general.fetch(api), file = () => X.readFiles(u.send(X.askFile(0, 5)))[0].content; const before = file();
    for (const p of general.params) { if (p.readOnly || p.key === 'in' || p.key === 'out') continue; const v = p.options ? p.options[1][0] : 5; writeParam(d, p, v); all(general.sendParam(p, v, d, ctx)); } same(await general.fetch(api), d); assert.deepEqual(file(), before, 'not kept yet');
    await general.actions[0].run(api); assert.notDeepEqual(file(), before);
    const s = await scale.fetch(api), p = by(scale, 'n60.fine'); writeParam(s, p, -9); all(scale.sendParam(p, -9, s, ctx)); assert.deepEqual(await scale.fetch(api), s); await scale.actions[0].run(api); const pick = (v) => { writeParam(d, by(general, 'scale'), v); all(general.sendParam(by(general, 'scale'), v, d, ctx)); }; pick(0); assert.equal((await scale.fetch(api))[121], 0); pick(13); assert.equal((await scale.fetch(api))[121], 247, 'User 2'); pick(0);
  });

  await t.test('nothing went wrong on the display', () => assert.deepEqual(u.errors, []));
});

test('S2R: a kit, and the complete dump', { skip }, async () => {
  const u = connect(), { ctx, api, all } = u; for (const n of [0, 1]) { const d = P.initPerformance(); P.namePerformance(d, `B${n}`); all(X.buildFile(0, { kind: 7, bank: n, program: 0, name: `B${n}        1`, folder: `BANK${n + 1}     ${n + 1}`, content: P.performanceToFile(d) })); }
  all(X.selectPerformance(0, 0, 0)); const drums = P.slotOf(120, 0); await kit.slots.scanBank(api, drums.bank, () => {}); const rom = await kit.slots.fetch(api, drums.bank, drums.slot); assert.ok(P.keysInUse(rom).length > 20); assert.equal(P.soundName(rom), 'Drum_Kit1');
  for (const k of '203 a04 d3 504 505 d5 703 d9 504 703 703'.split(' ')) k[0] === 'd' ? dial(u, +k.slice(1)) : key(u, parseInt(k, 16)); u.b.run(3000); quietly(u); await kit.slots.scanBank(api, drums.bank, () => {});
  const f = X.readFiles(u.send(X.askFile(0, 2))).find((x) => x.whole); let e = null; for (let i = 6; i + 18 <= f.content.length; i += 18) if (P.isUser(f.content[i + 10])) e = f.content.slice(i, i + 18); assert.ok(e && P.isKit(e[10]), 'a user kit'); const { bank, slot } = P.slotOf(e[12] - 1, e[13] - 1);
  const d = await kit.slots.fetch(api, bank, slot); for (const c of kit.kit.columns) { const p = kit.kit.param('kit', c.key, 38), q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }, v = q.options ? q.options[1][0] : q.max; writeParam(d, p, v); all(kit.sendParam(p, v, d, ctx)); }
  assert.ok(P.sameKit(await kit.fetch(api), d)); all(kit.slots.store(bank, slot, ctx, d)); assert.ok(await kit.slots.stored(api, bank, slot, d));
  const transport = new Emitter(), client = { send: async (m) => { for (const r of u.send(m)) transport.emit('sysex', r); } }, steps = fullDumpSteps(def).filter((s) => !/^Bank ([3-9]|10),|performance [3-90]$/.test(s.label)).map((s) => ({ ...s, gap: 0, timeout: 60, quiet: 5 }));
  const { results } = await runFullDump({ transport, client, ctx }, steps), msgs = results.flatMap((r) => r.messages), items = def.libraryItems(msgs, ctx).filter((i) => i.object), count = (o) => items.filter((i) => i.object === o).length;
  assert.deepEqual([count('performance'), count('sound'), count('kit')], [2, 0, 1]); assert.ok(count('effect1') > 20 && count('effect2') > 20); assert.ok(P.sameKit(items.find((i) => i.object === 'kit').data, d)); assert.deepEqual(u.errors, []);
});
