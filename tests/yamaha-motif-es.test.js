// Yamaha Motif ES: messages, parameters, effects, simulator, memories, dumps, translation (docs/devices/yamaha-motif-es.md).
// Its own OS: yamaha-motif-es-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-motif-es.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps, stepComplete } from '../js/devices/generic/fulldump.js';
/** Its own pages, without those of the plug-in boards (yamaha-plg-motif.test.js). */
const mine = (def) => def.objects.filter((o) => def.format.KIND[o.key]);

const F = def.format, [V, D, P, X, M, S] = def.objects, HEAD = 0x0e;
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() };
const by = (o, key) => o.params.find((p) => p.key === key), at = (key, base, off, i = 0) => F.blockAt(key, base, i).at + off;
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), text = (o, key, d) => { const p = by(o, key), v = shown(p, d); return v.hidden ? null : formatParam(v, readParam(d, p)); };
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
function open() {
  const sim = def.simulate(), sent = [], handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const r = handle(b);
    if (collect) { const messages = r.filter((x) => collect(null, x)); if (!messages.length || !complete(messages.map((raw) => ({ raw })))) throw new Error('no reply'); return { messages: messages.map((raw) => ({ raw })) }; }
    const one = r.find((x) => match(null, x)); if (!one) throw new Error('no reply'); return { raw: one };
  };
  const api = { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach((x) => { sent.push(Array.from(x)); handle(x); }) };
  return { sim, handle, sent, api };
}

test('the messages: header, blocks, footer; requests, changes, recognised or not', () => {
  assert.deepEqual(F.ask(ctx, [HEAD, 8, 5]), [0xf0, 0x43, 0x20, 0x7f, 0, 0x0e, 8, 5, 0xf7]);
  assert.deepEqual(F.change({ deviceId: 2 }, [0x40, 0, 1], [90]), [0xf0, 0x43, 0x12, 0x7f, 0, 0x40, 0, 1, 90, 0xf7]);
  assert.deepEqual([V, D, P, X, M].map((o) => list(o.toSyx(o.init(), ctx)).length), [39, 375, 22, 34, 7]);
  const m = F.bulk(ctx, [0, 0, 0], S.init().slice(0, 60));
  assert.equal(m.slice(5, -1).reduce((a, b) => a + b, 0) & 127, 0);
  assert.ok(def.recognise(Uint8Array.from(m)));
  m[12] ^= 1;
  assert.equal(F.parseBulk(m), null);
  assert.ok(!def.recognise(Uint8Array.from([0xf0, 0x43, 0, 0x5c, 0, 0, 0xf7])) && !def.recognise(Uint8Array.from(F.ask(ctx, [HEAD, 8, 0]))));
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  for (const o of mine(def)) assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
});

test('every byte with a range has a setting or is one of the known ones without a page', () => {
  const left = new Map();
  for (const o of mine(def)) for (const b of F.KIND[o.key].blocks) {
    const has = new Set(o.params.filter((p) => p.offset >= b.at && p.offset < b.at + b.len).flatMap((p) => Array.from({ length: p.size }, (_, i) => p.offset + i - b.at)));
    for (const [off, , min, max] of b.rows) if (min !== max && !has.has(off) && !(off < 10 && b === F.KIND[o.key].blocks[0] && o.name)) left.set(b.base, (left.get(b.base) ?? new Set()).add(off.toString(16)));
  }
  const got = Object.fromEntries([...left].map(([k, v]) => [k, [...v].join(' ')]));
  const part = '14', board = Array.from({ length: 0x43 }, (_, i) => i).filter((i) => F.BLOCK['302000'].rows.some(([o, , a, b]) => o === i && a !== b)).map((i) => i.toString(16)).join(' ');
  const want = { '000000': 'd 14 1d 21 22 23 24 27 28 29 2c', 407000: '36', 467000: '36', 300000: '36 5f', 360000: '36 5f', 302000: board, 362000: board, 310000: part, 370000: part, 316000: part, 376000: part, 410000: '2', 344000: '5', 384000: '5' };
  assert.deepEqual(got, want);
  for (const o of mine(def)) { assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []); }
});

test('every setting goes into the unit, with every kind of effect; both ends, with a text', () => {
  let n = 0;
  for (const o of mine(def)) {
    const { sim, handle } = open(), d = o.init();
    F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
    const list1 = o.params.filter((p) => o !== D || !/^k\d/.test(p.key) || /^k(0|72)_/.test(p.key));
    for (const end of [-1, 0]) for (const p of [...list1.filter((q) => q.effectType), ...list1.filter((q) => !q.effectType)]) {
      const v = shown(p, d);
      if (v.hidden) continue;
      const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
      writeShown(d, p, x, ctx);
      if (readParam(d, p) !== x && /_6[0-3]_b/.test(p.key)) continue; // the ninth insertion switch
      list(o.sendParam(p, x, d, {})).forEach(handle);
      assert.equal(readParam(d, p), x, `${p.key} ${v.label}`);
      assert.ok(String(formatParam(shown(p, d), x)).length, p.key);
      n++;
    }
    const at2 = (i) => { const b = F.KIND[o.key].blocks.find((q) => i >= q.at && i < q.at + q.len); return `${b.base}.${b.i}+${(i - b.at).toString(16)}`; };
    assert.deepEqual(Array.from(d).flatMap((v, i) => (v === sim.mem.edit[o.key][i] ? [] : [`${at2(i)} ${v} ${sim.mem.edit[o.key][i]}`])), [], o.key);
  }
  assert.ok(n > 5000, String(n));
});

test('an effect type brings its start values and names its settings', () => {
  let n = 0;
  for (const [block, o] of [['400100', V], ['400200', V], ['400300', V], ['301100', P]]) {
    const type = by(o, `${block}_00`);
    for (const [v] of type.options) {
      const d = o.init();
      writeShown(d, type, v, ctx);
      const rows = o.params.filter((p) => p.block.base === block && p.extra.fx !== undefined).map((p) => [p, shown(p, d)]).filter(([, q]) => !q.hidden);
      for (const [p, q] of rows) { assert.ok(q.label && readParam(d, p) >= q.min && readParam(d, p) <= q.max, `${block} ${v} ${q.label}`); n++; }
      if (v && block !== '301100') assert.ok(rows.length > 1, `${block} ${v}`);
    }
  }
  assert.ok(n > 1500, String(n));
});

test('settings that follow others', () => {
  const d = V.init(), set = (o, y, key, v) => assert.ok(writeShown(y, by(o, key), v, ctx) !== false);
  assert.equal(text(V, 'e1_430000_0a', d), null); // the distance of two filters
  set(V, d, 'e1_430000_00', 14);
  assert.ok(text(V, 'e1_430000_0a', d) !== null);
  assert.equal(text(V, 'e1_440000_04', d) === null, false); // low and high shelf
  set(V, d, 'e1_440000_00', 2);
  assert.equal(text(V, 'e1_440000_04', d), null);
  set(V, d, 'e1_410000_01', 1);
  assert.match(text(V, 'e1_410000_03', d), /^User /);
  const p = P.init();
  assert.equal(shown(by(P, '300300_00'), p).hidden, true); // the audio input's insertion waits for its switch
  set(P, p, '300000_60_b19', 1);
  assert.ok(!shown(by(P, '300300_00'), p).hidden);
  assert.deepEqual(shown(by(P, '300000_64'), p).options.map(([v]) => v), [0, 1, 2, 3, 127]);
  const m = M.init(), mode = by(M, '330000_0d');
  set(M, m, '330000_0d', 1);
  assert.deepEqual([m[0xe], m[0xf], m[0x10]], [63, 64, 0]);
  assert.equal(list(M.sendParam(mode, 1, m, ctx)).length, 11); // and its own name again
  // the envelope offsets of a part: two sets
  const q = X.init(), k = (off) => by(X, `p1_370000_${off}`);
  assert.deepEqual(['23', '25', '22', '26', '28', '2a', '27', '2b'].map((o) => `${k(o).group}/${k(o).label}=${formatParam(k(o), readParam(q, k(o)))}`).slice(0, 5), ['Amplitude EG offset/Attack=0', 'Amplitude EG offset/Decay=0', 'Amplitude EG offset/Sustain=0', 'Amplitude EG offset/Release=0', 'Filter offset/EG attack=0'].map((t) => t.replace('=0', `=${formatParam(k('27'), 64)}`)));
});

test('what the panel of the unit allows: eight insertion switches, its master modes and channels', () => {
  const o = open(), x = X.init(), bits = X.params.filter((p) => p.block.base === '360000' && p.offset - p.block.at >= 0x60 && /_b\d$/.test(p.key) && /^Part/.test(p.label)); X.sendAll.build(x, ctx).forEach(o.handle);
  let on = bits.filter((p) => readParam(x, p)).length;
  for (const p of bits) if (!readParam(x, p)) { writeShown(x, p, 1, ctx); if (readParam(x, p)) { on++; list(X.sendParam(p, 1, x, ctx)).forEach(o.handle); } }
  assert.equal(on, 8); assert.deepEqual(o.sim.mem.edit.mixing, x);
  assert.deepEqual(shown(by(M, '330000_0d'), M.init()).options.map(([v, t]) => `${v} ${t}`), ['0 Voice', '1 Performance', '2 Pattern', '3 Song']);
  const sys = S.init(), channels = ['000000_0a', '000000_0b'].map((k) => shown(by(S, k), sys).options.length);
  assert.deepEqual(channels, [18, 17]);
});

test('memories: read, store, play; what cannot be written stays', async () => {
  const o = open();
  for (const x of mine(def)) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  for (const [x, bank] of [[V, 9], [D, 0x28], [P, 0x40], [M, 0x70]]) {
    const n = x.slots.count(bank), d = x.setName(x.init(), 'Kept');
    x.slots.store(bank, n - 1, ctx, d).forEach(o.handle);
    assert.deepEqual(await x.slots.fetch(o.api, bank, n - 1), d, x.key);
    assert.ok(x.slots.writable(bank));
    if (x.slots.recall) list(x.slots.recall(bank, n - 1, ctx)).forEach(o.handle); else await x.slots.play(o.api, bank, n - 1);
    assert.equal(x.name(await x.fetch(o.api)), 'Kept', x.key);
  }
  assert.ok(!V.slots.writable(0) && !D.slots.writable(0x20));
  const foot = V.slots.store(8, 0, ctx, V.init()).at(-1);
  assert.deepEqual([def.gapAfter(foot, ctx), def.gapAfter(F.ask(ctx, [HEAD, 8, 0]), ctx), def.gapAfter(V.sendAll.build(V.init(), ctx).at(-1), ctx)], [40, 0, 0]);
  const g = { objectData: {} }, sys = await S.fetch({ ...o.api, g: { ...o.api.g, ...g }, ctx: { ...ctx, data: g.objectData } });
  const port = sys[0x19]; sys[0x19] = port ? 0 : 1;
  assert.equal(F.parseBulk(S.sendAll.build(sys, { ...ctx, data: g.objectData })[0]).data[0x19], port); // a whole send never moves the connection
});

test('the dump and its parts in the Head Library', () => {
  const o = open(), steps = fullDumpSteps(def), msgs = [];
  assert.ok(steps.every((s) => s.entry));
  for (const s of steps) {
    const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r));
    assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label);
    msgs.push(...got);
  }
  const items = def.libraryItems(msgs), count = (k) => items.filter((x) => x.object === k).length;
  assert.deepEqual(['voice', 'drum', 'performance', 'master', 'system'].map(count), [9 * 128, 97, 128, 128, 1]);
  assert.equal(items.length, 9 * 128 + 97 + 128 + 128 + 1);
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  assert.equal(items.find((x) => x.key === 'voice-9-4').label, 'User 2 005');
  const cur = def.libraryItems([...V.toSyx(V.setName(V.init(), 'Now'), ctx), [0xf0, 0x43, 0, 1, 0xf7]].map((x) => Uint8Array.from(x)));
  assert.deepEqual(cur.map((x) => [x.object, x.label, x.name]), [['voice', 'Current voice', 'Now'], [null, 'Other message', '']]);
});

test('translation: to the shared model and back', () => {
  const d = V.setName(V.init(), 'Big Bass'), set = (b, off, v, e = 0) => { d[at('voice', b, off, e)] = v; };
  set('400000', 3, 0); set('410000', 0, 1, 1); set('410000', 3, 2, 1); set('410000', 4, 60, 1); set('420000', 0, 76, 1); set('410020', 0, 100, 1); set('430000', 0, 4); set('430000', 1, 1); set('430000', 2, 20); set('430000', 5, 80); set('410020', 7, 33); set('440040', 3, 40);
  const c = V.toCommon(d);
  assert.deepEqual([c.name, c.voice.mode, c.osc.length, c.osc[1].coarse, c.filter.type, c.filter.slope], ['Big Bass', 'mono', 2, 12, 'lpf', 12]);
  assert.deepEqual(V.fromCommon(c).data, d);
  const { extra, ...plain } = c, back = V.fromCommon(plain).data;
  for (const [b, off, e] of [['400000', 3, 0], ['410000', 0, 1], ['410000', 3, 1], ['410000', 4, 1], ['420000', 0, 1], ['410020', 0, 1], ['430000', 0, 0], ['430000', 1, 0], ['430000', 2, 0], ['430000', 5, 0], ['410020', 7, 0], ['440040', 3, 0]]) assert.equal(back[at('voice', b, off, e)], d[at('voice', b, off, e)], `${b}+${off}`);
  for (const o of [D, P, X]) { const y = o.init(); const k = o.toCommon(y); assert.deepEqual(o.fromCommon(k).data, y); delete k.extra; assert.equal(o.fromCommon(k).data.length, o.size); }
  // whatever comes in, the values are ones the unit keeps
  for (const x of [{}, { osc: [{ wave: 'supersaw', sync: true, fine: 80 }, { wave: 'noise' }, { wave: 'sine' }, { wave: 'saw' }, { wave: 'square' }], filter: { type: 'hpf', cutoff: 2 }, voice: { mode: 'unison', bendUp: 48 }, effects: { reverb: { type: 'Plate', level: 1 }, modulation: { type: 'Phaser', level: 0.5 } }, lfo: [{ wave: 'saw', rate: 1 }] }]) {
    const o = open(), y = V.fromCommon(x).data;
    V.sendAll.build(y, ctx).forEach(o.handle);
    assert.deepEqual(o.sim.mem.edit.voice, y);
  }
  assert.deepEqual(D.fromCommon({ kind: 'rhythm', name: 'Kit', notes: [{ note: 36, wave: 'rom:BdHipSt1', level: 1 }, { note: 5 }] }).data.length, D.size);
});
