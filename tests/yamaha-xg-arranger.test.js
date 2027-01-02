// Yamaha Clavinova CVP and PSR arrangers: messages, tables, the demo unit behind the app's own client, files and translators, against Yamaha's Data
// Lists (docs/devices/yamaha-cvp-209.md), the MIDI Reference of the CVP-709 (docs/devices/yamaha-cvp-709.md) and the
// manuals of the PSR-8000 (docs/devices/yamaha-psr-8000.md) and the CP300 (docs/devices/yamaha-cp300.md), the Data List of the P-250 (docs/devices/yamaha-p-250.md), and the
// manual and the ROM lists of the PSR-740 (docs/devices/yamaha-psr740.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const IDS = ['yamaha-cvp-209', 'yamaha-cvp-207', 'yamaha-cvp-205', 'yamaha-psr-2100', 'yamaha-psr-1100', 'yamaha-psr2000', 'yamaha-psr-1000', ...[3, 4, 5].flatMap((g) => [9, 5, 3, 1].map((n) => `yamaha-cvp-${g}0${n}`)), 'yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701', 'yamaha-psr-8000', 'yamaha-cp300', 'yamaha-p-250', 'yamaha-psr740', 'yamaha-cvp-609', 'yamaha-psr-s950'];
const DEFS = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, (await import(`../js/devices/defs/${id}.js`)).default])));
const obj = (def, k) => def.objects.find((o) => o.key === k), list = (o) => (!o?.length ? [] : typeof o[0] === 'number' ? [o] : o), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), ctx = { deviceId: 0, channel: 0, names: {} };
const byKey = (def, o, key) => { const p = obj(def, o).params.find((q) => q.key === key); assert.ok(p, `${o} ${key}`); return p; };
const sent = (def, o, key, v, d = obj(def, o).init()) => { const p = byKey(def, o, key); writeParam(d, p, v); p.after?.(d, v); return list(p.send ? p.send(v, ctx, d) : obj(def, o).sendParam(p, v, d, ctx)).map(hex); };
function demo(def) {
  const sim = def.simulate(), t = new Emitter(); let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), send = (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); }, g = { client, ctx, transport: t, demo: true, objectData: {}, emit() {} };
  return { sim, send, done: async () => { await client.drain(); let t0; do { t0 = tail; await t0; await new Promise((r) => { setTimeout(r); }); } while (t0 !== tail); }, api: { g, ctx, send, toast() {}, request: async (m, match, get) => { const r = await client.request(Uint8Array.from(m), { match: (_m, raw) => match(raw), timeout: 1000 }); return get(r.raw ?? r); } } };
}

test('Clavinova: single settings as the Data Lists write them', () => {
  const d3 = DEFS['yamaha-cvp-309'], d2 = DEFS['yamaha-cvp-209'];
  assert.deepEqual(sent(d3, 'effects', 'variationType', 5 * 128)[0], 'f0 43 10 4c 02 01 40 05 00 f7'); assert.deepEqual(sent(d3, 'effects', 'insert2Part', 64), ['f0 43 10 4c 03 01 0c 40 f7']);
  assert.deepEqual(sent(d3, 'effects', 'eq4Shape', 1), ['f0 43 10 4c 02 40 14 01 f7']); assert.deepEqual(sent(d3, 'mic', 'ad13', 50), ['f0 43 10 4c 10 00 13 32 f7']); assert.deepEqual(sent(d3, 'mic', 'vhType', 92 * 128)[0], 'f0 43 10 4c 04 00 00 5c 00 f7'); assert.deepEqual(sent(d3, 'mic', 'vh14', 127), ['f0 43 10 4c 04 00 14 7f f7']);
  assert.deepEqual(sent(d3, 'parts', 'p3_29', 0), ['f0 43 10 4c 0a 03 40 00 f7']); assert.deepEqual(sent(d3, 'parts', 'p3_72', 0), ['f0 43 10 4c 08 03 72 00 f7']);
  // a panel voice: bank MSB, LSB, program, then the part is asked for (CVP-309, GrandPiano1: 0, 122, 1)
  assert.deepEqual(sent(d3, 'parts', 'p0_panel', 122 * 128), ['f0 43 10 4c 08 00 01 00 f7', 'f0 43 10 4c 08 00 02 7a f7', 'f0 43 10 4c 08 00 03 00 f7', 'f0 43 20 4c 08 00 00 f7']);
  assert.deepEqual(sent(d3, 'panel', 'section', 8), ['f0 43 7e 00 08 7f f7']); assert.deepEqual(sent(d3, 'panel', 'type', 8), ['f0 43 7e 02 31 08 7f 7f f7']); assert.deepEqual(sent(d3, 'panel', 'clock', 3), ['f0 43 73 01 03 f7']); assert.deepEqual(sent(d3, 'panel', 'vocoder', 2), ['f0 43 73 01 11 00 50 10 02 f7']);
  assert.deepEqual(sent(d3, 'voices', 'c2d2', 0x30), ['f0 43 73 01 50 11 02 02 30 f7']); assert.deepEqual(sent(d2, 'panel', 'variation', 7), ['f0 43 73 01 31 00 02 07 f7']);
  // the Organ Flutes bulk: channel, 17 settings, 4 zeros, the checksum of the data
  const [organ] = sent(d3, 'voices', 'c1o0', 5), b = organ.split(' ').map((x) => parseInt(x, 16)); assert.equal(organ, 'f0 43 73 01 06 0b 00 00 01 06 01 05 00 00 00 00 00 00 08 08 00 00 00 00 00 00 00 09 00 00 00 00 62 f7'); assert.equal(b.slice(11, -1).reduce((s, x) => s + x, 0) % 128, 0);
});

test('Clavinova: what a model has not is not on its pages', () => {
  const has = (id, o) => !!obj(DEFS[id], o), keys = (id, o) => obj(DEFS[id], o).params.map((p) => p.key);
  assert.deepEqual(IDS.filter((id) => !has(id, 'mic')), ['yamaha-psr-1100', 'yamaha-psr-1000', 'yamaha-cvp-301', 'yamaha-cvp-401', 'yamaha-cvp-501', 'yamaha-cvp-701', 'yamaha-cp300', 'yamaha-p-250']); assert.ok(!keys('yamaha-cvp-205', 'mic').includes('vhType'));
  assert.deepEqual(IDS.map((id) => DEFS[id]._test.X.INSERTIONS), [5, 3, 0, 3, 0, 3, 0, 5, 3, 3, 3, 5, 3, 3, 3, 6, 3, 3, 3, 6, 3, 3, 4, 3, 3, 4, 6, 3]);
  assert.deepEqual(IDS.filter((id) => !keys(id, 'effects').includes('eqType')), ['yamaha-cvp-205', 'yamaha-psr-1100', 'yamaha-psr-1000']); assert.ok(!keys('yamaha-cvp-209', 'parts').includes('p0_29')); assert.ok(!keys('yamaha-cvp-301', 'voices').includes('c0d2'));
});

test('Clavinova: every setting has its own place, a list value or a range, and a text', () => {
  for (const [id, def] of Object.entries(DEFS)) for (const o of def.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${id} ${o.key}: keys`); assert.equal(init.length, o.size, `${id} ${o.key}`);
    for (const p of o.params) {
      const q = { ...p, ...p.dynamic?.(init, ctx) }; if (q.hidden) continue;
      const v = readParam(init, q), { min, max } = paramRange(q), what = `${id} ${o.key} ${p.key} ${p.label}`;
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${what}: ${v} is no option`); else assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`);
      assert.ok(!/undefined|NaN/.test(`${q.label} ${formatParam(q, v)}`), what);
    }
  }
});

test('Clavinova: every effect type of every block: values, texts, its place', () => {
  for (const [id, def] of Object.entries(DEFS)) {
    const o = obj(def, 'effects'), X = def._test.X, base = o.init();
    for (const p of o.params.filter((x) => x.kind === 'fxType' || x.kind === 'insType')) for (const [v, name] of p.options) {
      const d = Uint8Array.from(base); writeParam(d, p, v); p.after(d, v);
      for (const q of o.params.filter((x) => x.section === p.section && /(P|W)\d+$/.test(x.key))) {
        const s = { ...q, ...q.dynamic(d) }; if (s.hidden) continue;
        for (const x of s.options ? s.options.map(([y]) => y) : [s.min, s.max]) { const e = Uint8Array.from(d); writeParam(e, q, x); assert.equal(readParam(e, q), x, `${id} ${name} ${q.key}`); assert.ok(!/undefined|NaN/.test(formatParam(s, x)), `${id} ${name} ${s.help}`); }
        const y = readParam(d, q); assert.ok(y >= (s.min ?? 0) && y <= s.max, `${id} ${p.key} ${name} ${s.help}: ${y}`);
        if (/W\d+$/.test(q.key)) assert.match(hex(list(o.sendParam(q, y, d, ctx))[0]), /^f0 43 10 4c 03 0. [34][0-9a-e] .. .. f7$/);
      }
    }
    assert.ok(X.EFFECT_TYPES.reverb.length > 20);
  }
});

test('Clavinova: reads, sends and reads back every page', async () => {
  for (const [id, def] of Object.entries(DEFS)) {
    const u = demo(def);
    for (const o of def.objects.filter((x) => x.fetch)) {
      const d = await o.fetch(u.api); same(d, o.init(), `${id} ${o.key} as it starts`);
      if (o.key === 'effects') { // a type with two-byte values in the first insertion
        const p = o.params.find((x) => x.key === 'insert1Type'), wide = p && def._test.X.insTypes(0).find((t) => def._test.X.isWide(t));
        if (wide) { writeParam(d, p, wide[0] * 128 + wide[1]); p.after(d); const w = o.params.find((x) => x.key === 'insert1W1'), s = { ...w, ...w.dynamic(d) }; writeParam(d, w, s.max); }
      }
      for (const [i, p] of o.params.entries()) {
        const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || p.relayout || p.kind || /Type|insert1W/.test(p.key)) continue;
        const r = paramRange(s); writeParam(d, p, s.options ? s.options[i % s.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1)));
      }
      u.send(o.sendAll.build(d, ctx)); await u.done(); same(await o.fetch(u.api), d, `${id} ${o.key} after a send`); same(o.fromSyx(o.sendAll.build(d, ctx).map((m) => Uint8Array.from(m))), d, `${id} ${o.key} from a file`);
    }
  }
});

test('Clavinova: a voice, a kit and an effect type live', async () => {
  const def = DEFS['yamaha-cvp-509'], u = demo(def), parts = obj(def, 'parts'), d = parts.init();
  u.send(parts.sendParam(byKey(def, 'parts', 'p0_panel'), 0, (writeParam(d, byKey(def, 'parts', 'p0_panel'), byKey(def, 'parts', 'p0_panel').options[3][0]), d), ctx)); await u.done(); same((await parts.fetch(u.api)).slice(1, 4), d.slice(1, 4));
  const kit = byKey(def, 'parts', 'p2_bank'); writeParam(d, kit, 127 * 128); u.send(parts.sendParam(kit, 0, d, ctx)); await u.done(); assert.ok((await parts.fetch(u.api))[2 * 128 + 7] > 0, 'a kit makes it a drum part');
  const fx = obj(def, 'effects'), e = fx.init(), t = byKey(def, 'effects', 'insert3Type'), v = t.options[20][0]; writeParam(e, t, v); t.after(e, v); u.send(fx.sendParam(t, v, e, ctx)); await u.done(); same(await fx.fetch(u.api), e);
  const voices = obj(def, 'voices'), panel = obj(def, 'panel'), od = voices.init(); writeParam(od, byKey(def, 'voices', 'c4o3'), 6); const m = Uint8Array.from(voices.sendParam(byKey(def, 'voices', 'c4o3'), 6, od, ctx)); same(voices.receive(m, voices.init()), od); same(voices.fromSyx([m]), od);
  assert.equal(readParam(panel.receive(Uint8Array.from([0xf0, 0x43, 0x7e, 0, 0x21, 0x7f, 0xf7]), panel.init()), byKey(def, 'panel', 'section')), 0x21); assert.equal(panel.receive(Uint8Array.from([0xf0, 0x43, 0x7e, 0, 0x21, 0, 0xf7]), panel.init()), null);
});

test('Clavinova: voices and kits of a model', () => {
  const X = (id) => DEFS[id]._test.X;
  assert.equal(X('yamaha-cvp-309').voiceName(0, 122, 0), 'GrandPiano1'); assert.equal(X('yamaha-cvp-301').voiceName(0, 123, 0), '001'); assert.equal(X('yamaha-cvp-309').voiceName(0, 0, 0), 'Grand Piano');
  for (const id of IDS) { const x = X(id); assert.ok(x.KITS.length && x.KITS[0].msb === 127 && x.KITS[0].pgm === 0, id); if (x.model.data) for (const k of x.KITS) assert.ok(x.kitNotes(k.msb, k.pgm).length > 10, `${id} ${k.name}`); }
  const def = DEFS['yamaha-cvp-309'], maps = obj(def, 'drums').kit.maps(null, ctx, { objectData: { parts: obj(def, 'parts').init() } }); assert.ok(maps[0].kit.notes.length > 60);
});

test('Clavinova: Head Library translation', () => {
  for (const [id, def] of Object.entries(DEFS)) {
    for (const key of ['parts', 'effects', 'drums']) { const o = obj(def, key), d = o.init(), c = JSON.parse(JSON.stringify(o.toCommon(d, ctx))); same(o.fromCommon(c, o.init()).data, d, `${id} ${key}`); delete c.extra; const r = o.fromCommon(c, o.init()); assert.equal(r.data.length, d.length); }
    const o = obj(def, 'effects'), r = o.fromCommon({ kind: 'effect', effects: { reverb: { type: 'Hall', seconds: 2.4, level: 0.5 }, chorus: { type: 'Chorus', rate: 0.2, depth: 0.5, level: 0.4 }, delay: { ms: 300, feedback: 0.4, level: 0.3 } } }, o.init());
    const c = o.toCommon(r.data).effects; assert.equal(c.reverb.seconds, 2.4, id); assert.equal(c.delay.ms, 300, id); assert.ok(Math.abs(c.delay.feedback - 0.4) < 0.02, id);
    // every type of DSP 1 has a common form
    for (const p of [byKey(def, 'effects', 'variationType'), byKey(def, 'effects', 'reverbType')]) for (const [v] of p.options) { const d = o.init(); writeParam(d, p, v); p.after(d, v); JSON.stringify(o.toCommon(d)); }
  }
});

test('Clavinova: a dump is told apart, its model name stays home', () => {
  const def = DEFS['yamaha-cvp-409'], all = def.objects.filter((o) => o.sendAll).flatMap((o) => o.sendAll.build(o.init(), ctx)).map((m) => Uint8Array.from(m));
  assert.deepEqual(def.libraryItems(all).map((x) => x.object).sort(), ['drums', 'effects', 'mic', 'parts', 'system']); assert.ok(all.every((m) => def.isOwn(m) && def.recognise(m) && !def.skipOnSend(m)));
  const [name] = def.simulate().handle([0xf0, 0x43, 0x20, 0x4c, 1, 0, 0, 0xf7]); assert.match(String.fromCharCode(...name.slice(9, -2)), /^CVP-409/); assert.ok(def.skipOnSend(name));
});

test('CVP-709: the two-byte values of an insertion are read with the checksum that the unit makes from their 8-bit halves', () => {
  const X = DEFS['yamaha-cvp-709']._test.X, head = [0, 20, 3, 0, 0x30], values = [200, 3000, 5, 0, 0, 0, 0, 0, 0, 0], data = values.flatMap((v) => [v >> 7, v & 127]);
  const sum = (d) => -[...head, ...d].reduce((a, b) => a + b, 0) & 127, msg = (c) => [0xf0, 0x43, 0, 0x4c, ...head, ...data, c, 0xf7], own = sum(values.flatMap((v) => [v >> 8, v & 255]));
  assert.notEqual(own, sum(data)); for (const c of [own, sum(data)]) assert.deepEqual(X.parseXg(msg(c)), { bulk: true, addr: [3, 0, 0x30], data }); assert.equal(X.parseXg(msg((own + 1) & 127)), null);
});

test('CVP-709: what is new in its generation', () => {
  const def = DEFS['yamaha-cvp-709'], X = def._test.X, fx = byKey(def, 'effects', 'insert1Type'), show = (o, d, key) => { const p = byKey(def, o, key); return { ...p, ...p.dynamic?.(d, ctx) }; };
  // counts of the type lists of pages 2-7, less the four halls that the program takes in the reverb block only, and single types: Vintage Compressor 124/4, Real Large Hall 1/32
  assert.deepEqual(['reverb', 'chorus', 'variation'].map((k) => X.EFFECT_TYPES[k].length), [59, 107, 324]); assert.equal(fx.options.length, 323); assert.ok(fx.options.some(([v, t]) => v === 124 * 128 + 4 && t === 'Vintage Compressor')); assert.ok(byKey(def, 'effects', 'reverbType').options.some(([v, t]) => v === 128 + 32 && t === 'Real Large Hall'));
  assert.equal(byKey(DEFS['yamaha-cvp-701'], 'effects', 'insert1Type').options.length, 296);
  const d = obj(def, 'effects').init(); writeParam(d, fx, 124 * 128 + 4); fx.after(d, 124 * 128 + 4);
  const rows = obj(def, 'effects').params.filter((p) => p.section === 'insert1' && /[PW]\d+$/.test(p.key)).map((p) => ({ ...p, ...p.dynamic(d) })).filter((p) => !p.hidden), at = (name) => rows.find((r) => r.help === name);
  // tables 22-24 of the document at their ends and in the middle
  assert.equal(formatParam(at('Attack'), 0), '0.022ms'); assert.equal(formatParam(at('Attack'), 200), '50.40ms'); assert.equal(formatParam(at('Release'), 95), '131.22ms'); assert.equal(formatParam(at('Input Level'), 96), '-19.13dB');
  const w = byKey(def, 'effects', 'insert1W2'); writeParam(d, w, 100); assert.deepEqual(list(obj(def, 'effects').sendParam(w, 100, d, ctx)).map(hex), ['f0 43 10 4c 03 00 32 00 64 f7', 'f0 43 10 4c 03 00 03 64 f7']); writeParam(d, w, 150); assert.equal(hex(obj(def, 'effects').sendParam(w, 150, d, ctx)), 'f0 43 10 4c 03 00 32 01 16 f7');
  // the vocal harmony: the types of its own and the four of XG use one set of 48 settings, each type its own part of it
  const m = obj(def, 'mic').init(), type = byKey(def, 'mic', 'vhType'); writeParam(m, type, 90 * 128); assert.ok(show('mic', m, 'vhn1').hidden && !show('mic', m, 'vhn17').hidden && show('mic', m, 'vhn17').max === 38 && !show('mic', m, 'vhn43').hidden); writeParam(m, type, 12 * 128 + 33); assert.equal(formatParam(type, readParam(m, type)), 'StudioVocals'); assert.ok(!show('mic', m, 'vhn48').hidden);
  const has = (x, k) => obj(x, 'mic').params.some((p) => p.key === k); assert.ok(!has(def, 'vh03')); assert.equal(byKey(def, 'mic', 'vhn43').label, 'Harmony Effect'); assert.equal(formatParam(byKey(def, 'mic', 'vhn43'), 11), 'Cmp'); assert.equal(formatParam(byKey(def, 'mic', 'vhn29'), 64), '+0 oct.'); assert.equal(formatParam(byKey(def, 'mic', 'vhn17'), 40), 'Parallel'); assert.equal(show('mic', Uint8Array.from(obj(def, 'mic').init(), (x, i) => (i === 0x20 ? 90 : i === 0x21 ? 0 : x)), 'vhn17').options.length, 39); assert.equal(formatParam(byKey(def, 'mic', 'vhn12'), 1), 'min (Natural)'); assert.equal(formatParam(byKey(def, 'mic', 'vhn19'), 3), 'Hard'); assert.ok(has(def, 'vhn20') && !has(DEFS['yamaha-cvp-609'], 'vhn20'));
  // the vocal effect: its own types; the first ten settings have two bytes
  const fxType = byKey(def, 'mic', 'vhFxType'); assert.equal(fxType.options.length, 24); assert.equal(byKey(DEFS['yamaha-cvp-609'], 'mic', 'vhFxType').options.length, 26); writeParam(m, fxType, 5 * 128 + 16); fxType.after(m, 5 * 128 + 16);
  assert.equal(formatParam(fxType, readParam(m, fxType)), 'Vocal Doubler'); assert.equal(show('mic', m, 'vhFxP1').label, 'Lch Delay'); assert.equal(formatParam(show('mic', m, 'vhFxP1'), readParam(m, byKey(def, 'mic', 'vhFxP1'))), '18.0ms'); assert.ok(show('mic', m, 'vhFxP10').hidden);
  assert.deepEqual(sent(def, 'mic', 'vhFxP1', 300), ['f0 43 10 4c 04 00 62 02 2c f7']); assert.deepEqual(sent(def, 'mic', 'vhFxP13', 9), ['f0 43 10 4c 04 00 7c 09 f7']);
  assert.deepEqual(sent(def, 'mic', 'vhFxType', 21 * 128), ['f0 43 10 4c 04 00 60 15 00 f7', 'f0 43 20 4c 04 00 60 f7', 'f0 43 20 4c 04 00 7a f7']);
  assert.deepEqual(sent(def, 'mic', 'vhn11', 5), ['f0 43 10 4c 04 00 20 05 f7']); assert.deepEqual(sent(def, 'mic', 'vhn48', 5), ['f0 43 10 4c 04 00 45 05 f7']); assert.deepEqual(sent(def, 'mic', 'vhFx', 127), ['f0 43 10 4c 04 00 76 7f f7']);
  // what the document has and the program does not take: 10 00 30-60, the EQ and the source of a drum note, the harmony type 13, Intro D and Ending D
  assert.ok(!obj(def, 'mic').params.some((p) => p.key === 'ad35')); assert.equal(obj(def, 'drums').params.length, obj(DEFS['yamaha-cvp-509'], 'drums').params.length); assert.ok(!type.options.some(([v]) => v >> 7 === 13)); assert.ok(!byKey(def, 'panel', 'section').options.some(([, t]) => t === 'Intro D'));
  assert.deepEqual(sent(def, 'voices', 'c0o15', 2)[0].split(' ').slice(26, 27), ['02']); assert.deepEqual(sent(def, 'panel', 'note', 1), ['f0 43 73 01 11 00 50 00 01 f7']); assert.deepEqual(sent(def, 'voices', 'c2d4', 0x50), ['f0 43 73 01 50 11 02 04 50 f7']);
});

test('a unit without a voice list takes any bank and kit by number', () => {
  for (const id of ['yamaha-cvp-705', 'yamaha-psr-1000', 'yamaha-psr2000']) {
    const def = DEFS[id], d = obj(def, 'parts').init(), msb = byKey(def, 'parts', 'p2_msb'), lsb = byKey(def, 'parts', 'p2_lsb'), bank = byKey(def, 'parts', 'p2_bank');
    writeParam(d, msb, 8); writeParam(d, lsb, 33); assert.equal(readParam(d, bank), 8 * 128 + 33); assert.deepEqual(list(obj(def, 'parts').sendParam(lsb, 33, d, ctx)).map(hex).slice(0, 3), ['f0 43 10 4c 08 02 01 08 f7', 'f0 43 10 4c 08 02 02 21 f7', 'f0 43 10 4c 08 02 03 00 f7']);
    assert.equal(def._test.X.voiceOptions(127, 0).length, 128); assert.ok(def._test.X.kitNotes(127, 0).some(([n, t]) => n === 36 && /^(Bass Drum|Kick|BD)/.test(t))); assert.deepEqual(def._test.X.kitNotes(127, 16)[0], [13, '']);
  }
  assert.ok(!obj(DEFS['yamaha-cvp-509'], 'parts').params.some((p) => p.key === 'p0_msb'));
});

test('PSR-8000: its own blocks, lists and messages', () => {
  const def = DEFS['yamaha-psr-8000'], X = def._test.X, parts = obj(def, 'parts'), fx = obj(def, 'effects');
  // 261 panel voices and 13 kits (page 203), the counts of the type lists (pages 189-190) with NO EFFECT / THRU
  assert.equal(X.PANEL_OPTIONS.length, 261 + 13); assert.equal(X.KITS.length, 13); assert.deepEqual(['reverb', 'chorus', 'variation', 'insertion'].map((k) => (k === 'insertion' ? X.insTypes(0) : X.EFFECT_TYPES[k]).length), [24, 20, 97, 83]);
  assert.equal(X.voiceName(0, 112, 0), 'Grand Piano'); assert.equal(X.voiceName(0, 118, 66), 'Growl Sax'); assert.equal(X.voiceName(126, 0, 1), 'SFX Kit 2'); assert.equal(new Map(X.kitNotes(127, 48)).get(35), 'Gran Cassa'); assert.equal(new Map(X.kitNotes(127, 25)).get(31), 'Snare Noisy 4'); assert.equal(new Map(X.kitNotes(126, 0)).get(36), 'Cutting Noise');
  assert.deepEqual([...new Set(parts.params.filter((p) => p.part === 0 && p.addr).map((p) => p.addr[2]))].filter((a) => (a >= 0x30 && a < 0x41 && a !== 0x35) || (a > 0x52 && a < 0x67) || (a > 0x68 && a < 0x72)), []);
  assert.deepEqual(fx.params.filter((p) => p.section === 'insert1' && p.group === 'Controllers').length, 3); assert.equal(byKey(def, 'effects', 'insert1Type').label, 'DSP 4 Type'); assert.equal(byKey(def, 'effects', 'variationType').label, 'DSP 3 Type'); assert.ok(!fx.params.some((p) => p.key === 'variationAc1'));
  // the tempo delays: ranges of values with one note value (table 12)
  for (const [key, w] of [['variationType', 'variationP1'], ['insert1Type', 'insert1W1']]) {
    const d = fx.init(), t = byKey(def, 'effects', key), p = byKey(def, 'effects', w), show = (v) => { writeParam(d, p, v); const q = { ...p, ...p.dynamic(d) }; return q.options.find(([x]) => x === v)?.[1]; };
    writeParam(d, t, 5 * 128 + 17); t.after(d, 5 * 128 + 17); assert.deepEqual([1, 1183, 1184, 1578, 1579, 1776, 2368, 3157, 3550, 3551, 4734, 6312, 7100].map(show), ['16th', '16th', '16th/3', '16th/3', '16th.', '8th', '8th/3', '8th.', '8th.', '4th', '4th/3', '4th.', '4th.'], key);
  }
  // its own messages
  assert.deepEqual(sent(def, 'panel', 'tempo', 120), ['f0 43 7e 01 00 1e 42 20 f7']); assert.deepEqual(sent(def, 'panel', 'section', 25), ['f0 43 7e 00 19 7f f7']); assert.deepEqual(sent(def, 'panel', 'notePart', 3), ['f0 43 73 01 11 00 50 01 03 f7']); assert.deepEqual(sent(def, 'panel', 'vhChorus', 9), ['f0 43 73 01 11 00 50 12 09 f7']); assert.deepEqual(sent(def, 'panel', 'doc', 0x14), ['f0 43 73 01 14 f7']);
  assert.deepEqual(sent(def, 'voices', 'c3s0', 127), ['f0 43 73 01 11 03 51 00 7f f7']); assert.deepEqual(sent(def, 'voices', 'c3s1', 0), ['f0 43 73 01 11 03 45 00 f7']);
  const panel = obj(def, 'panel'), voices = obj(def, 'voices'), got = (o, key, ...b) => readParam(o.receive(Uint8Array.from([0xf0, 0x43, ...b, 0xf7]), o.init()), byKey(def, o.key, key));
  assert.equal(got(panel, 'section', 0x7e, 0, 0x0c, 0x7f), 9); assert.equal(got(panel, 'tempo', 0x7e, 1, 0, 0x1e, 0x42, 0x20), 120); assert.equal(got(voices, 'c3s0', 0x73, 1, 0x11, 3, 0x51, 0, 0x7f), 127); assert.equal(got(voices, 'c3s1', 0x73, 1, 0x11, 3, 0x45, 0), 0);
  assert.equal(formatParam(byKey(def, 'voices', 'c0o16'), 0), 'Max'); assert.ok(!voices.params.some((p) => p.key === 'c0o2'));
});

test('CP300: its own blocks, lists and messages', () => {
  const def = DEFS['yamaha-cp300'], X = def._test.X, fx = obj(def, 'effects');
  // 50 panel voices (page 105), 12 kits (pages 112-113), the counts of the type lists (page 114) with No Effect and Thru
  assert.equal(X.PANEL_OPTIONS.length, 50 + 12); assert.equal(X.KITS.length, 12); assert.deepEqual([X.EFFECT_TYPES.reverb, X.EFFECT_TYPES.chorus, X.EFFECT_TYPES.variation, X.insTypes(0)].map((l) => l.length), [25, 25, 123, 123]);
  assert.equal(X.voiceName(0, 122, 0), 'Grand Piano 1'); assert.equal(X.voiceName(0, 120, 4), 'Amp.Sim.Vintage E.P.'); assert.equal(X.voiceName(127, 0, 27), 'Dance Kit'); assert.equal(new Map(X.kitNotes(127, 27)).get(35), 'Kick Techno L'); assert.equal(new Map(X.kitNotes(127, 32)).get(35), 'Kick Tight'); assert.equal(new Map(X.kitNotes(126, 1)).get(36), 'Phone Call');
  assert.deepEqual(['parts', 'effects', 'drums', 'voices', 'system'], def.objects.map((o) => o.key).sort((a, b) => ['parts', 'effects', 'drums', 'voices', 'system'].indexOf(a) - ['parts', 'effects', 'drums', 'voices', 'system'].indexOf(b)));
  assert.equal(byKey(def, 'effects', 'insert1Type').label, 'Insertion 1 Type'); assert.equal(byKey(def, 'effects', 'variationType').label, 'Variation Type'); assert.deepEqual(fx.sections.map((x) => x.label), ['Reverb', 'Chorus', 'Variation', 'Insertion 1', 'Insertion 2', 'Insertion 3', 'Master EQ']);
  // the reverbs of page 115's second table have seven parameters
  { const d = fx.init(), t = byKey(def, 'effects', 'reverbType'); writeParam(d, t, 128 + 17); t.after(d, 128 + 17); assert.deepEqual(fx.params.filter((p) => /^reverbP\d/.test(p.key)).map((p) => ({ ...p, ...p.dynamic(d) })).filter((p) => !p.hidden).map((p) => p.label), ['Reverb Time', 'Diffusion', 'Initial Delay', 'HPF Cutoff', 'LPF Cutoff', 'Dry/Wet', 'High Damp']); }
  // a drum note: 16 bytes and the 14 of its EQ, without a source
  assert.equal(X.NOTE_SIZE, 30); assert.equal(obj(def, 'drums').size, 2 * 79 * 30); const eq = obj(def, 'drums').params.filter((p) => /^EQ /.test(p.label) && p.addr[0] === 0x31 && p.addr[1] === 36).map((p) => [p.label, p.addr[2]]);
  assert.deepEqual(eq, [['EQ Low Freq', 0x24], ['EQ Low Gain', 0x20], ['EQ High Freq', 0x25], ['EQ High Gain', 0x21]]);
  // the depths of the piano voices (page 135)
  assert.deepEqual([2, 3, 4, 5].map((b) => sent(def, 'voices', `c1d${b}`, 9)[0]), [2, 3, 4, 5].map((b) => `f0 43 73 01 50 11 01 0${b} 09 f7`)); assert.equal(readParam(obj(def, 'voices').init(), byKey(def, 'voices', 'c0d5')), 64);
  // its own bulk dump is kept as it came
  const dump = Uint8Array.from([0xf0, 0x43, 0, 0x7f, 0x1c, 4, 0, 1, 0, 1, 0x30, 0, 0, 5, 0x40, 0xf7]); assert.ok(def.isOwn(dump)); assert.equal(def.skipOnSend(dump), null); assert.deepEqual(def.libraryItems([dump]).map((x) => [x.key, x.msgs.length]), [['dumps', 1]]);
});

test('P-250: its own type lists, and the bank by number', () => {
  const def = DEFS['yamaha-p-250'], X = def._test.X, fx = obj(def, 'effects');
  // page 12: 25 reverb, 20 chorus, 126 variation / insertion types, and the two that stand only in the panel's list (71/27, 72/20)
  assert.deepEqual([X.EFFECT_TYPES.reverb, X.EFFECT_TYPES.chorus, X.EFFECT_TYPES.variation, X.insTypes(0)].map((l) => l.length), [25, 20, 128, 128]); assert.equal(X.KITS.length, 12); assert.equal(new Map(X.kitNotes(127, 27)).get(35), 'Kick Techno L');
  // no list of panel voices: bank MSB and LSB as numbers
  assert.ok(!obj(def, 'parts').params.some((p) => p.key === 'p0_panel')); assert.equal(sent(def, 'parts', 'p2_lsb', 122)[1], 'f0 43 10 4c 08 02 02 7a f7'); assert.ok(!DEFS['yamaha-cp300'].objects.find((o) => o.key === 'parts').params.some((p) => p.key === 'p0_lsb'));
  // Karaoke without Density (page 14), Auto Wah without Drive (page 16)
  const shown = (type) => { const d = fx.init(), t = byKey(def, 'effects', 'insert1Type'); writeParam(d, t, type); t.after(d, type); return fx.params.filter((p) => /^ins(ert)?1P\d/.test(p.key)).map((p) => ({ ...p, ...p.dynamic(d) })).filter((p) => !p.hidden).map((p) => p.label); };
  assert.deepEqual(shown(20 * 128), ['Delay Time', 'Feedback Level', 'HPF Cutoff', 'LPF Cutoff', 'Dry/Wet']); assert.ok(!shown(78 * 128).includes('Drive')); assert.deepEqual(shown(71 * 128 + 19), []);
  assert.deepEqual(sent(def, 'voices', 'c1d5', 9), ['f0 43 73 01 50 11 01 05 09 f7']); assert.deepEqual(def.unitSetup.map((x) => x.name), ['HOST SELECT', 'ReceiveParameter', 'TransmitParameter', 'MidiInChannel: Ch 1-16']);
});

test('CVP-609, CVP-709, PSR-S950: styles by folder, and the two messages that stop the unit stay in', () => {
  for (const [id, n, first] of [['yamaha-cvp-609', 568], ['yamaha-cvp-709', 602], ['yamaha-psr-s950', 410, '60sSuperGroup']]) {
    const def = DEFS[id], o = obj(def, 'panel'), p = byKey(def, 'panel', 'style'), folder = byKey(def, 'panel', 'styleGroup'); assert.equal(p.options.length, n + 1, id); if (first) assert.equal(p.options[1][1], `001 ${first}`);
    assert.deepEqual(sent(def, 'panel', 'style', 1), ['f0 43 73 01 11 00 16 00 00 f7']); assert.deepEqual(sent(def, 'panel', 'style', n), [`f0 43 73 01 11 00 16 ${hex([(n - 1) * 2 >> 7, (n - 1) * 2 & 127])} f7`]); assert.deepEqual(sent(def, 'panel', 'styleGroup', 1), []);
    const at = (d) => p.dynamic(d).options.map(([v]) => v), d = o.init(), all = folder.options.flatMap(([g]) => { folder.set(d, g); assert.equal(p.get(d), 0); return at(d).slice(1); }); assert.deepEqual(all, Array.from({ length: n }, (_, i) => i + 1));
    for (const x of [0, 1]) { const m = list(p.send(n, ctx, d))[0]; m[8] += x; const r = o.receive(Uint8Array.from(m), o.init()); assert.equal(p.get(r), n); assert.ok(at(r).includes(n)); } // the odd number is the same style
    assert.equal(o.receive(Uint8Array.from([0xf0, 0x43, 0x73, 1, 0x11, 0, 0x16, 127, 126, 0xf7]), o.init()) ?? null, null);
  }
  for (const id of ['yamaha-cvp-609', 'yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701', 'yamaha-psr-s950']) for (const body of [[0x60, 0], [0x50, 0x16, 0, 1], [0x50, 0x16, 0, 127]]) for (const head of [[1], [0x7f, 1]]) {
    const def = DEFS[id], m = [0xf0, 0x43, 0x73, ...head, ...body, 0xf7]; assert.ok(def.neverSend(m), `${id} ${hex(m)}`); assert.ok(def.skipOnSend(m), `${id} ${hex(m)}`); assert.equal(def.libraryItems([m]).length, 0, `${id} ${hex(m)}`);
  }
});
test('CVP-609, CVP-709, PSR-S950: Harmony/Echo on the page Panel, both ways', () => {
  for (const id of ['yamaha-cvp-609', 'yamaha-cvp-709', 'yamaha-psr-s950']) {
    const def = DEFS[id], o = obj(def, 'panel'), P = (k) => o.params.find((x) => x.key === `he${k}`), d = o.init(), put = (k, v) => { d[P(k).offset] = v; return list(P(k).send(v, ctx, d)).map(hex); };
    assert.deepEqual(put('on', 127), ['f0 43 73 01 50 04 00 00 7f f7']); assert.deepEqual(put('type', 5), ['f0 43 73 01 51 04 00 00 02 01 01 f7']); assert.deepEqual(P('speed').dynamic(d), { hidden: true }); assert.deepEqual(put('type', 16), ['f0 43 73 01 51 04 00 00 02 0c 00 f7']);
    assert.deepEqual(P('speed').dynamic(d).options.map(([, t]) => t), ['12', '16', '24', '32']); assert.deepEqual(put('speed', 2), ['f0 43 73 01 51 04 00 00 02 0c 02 f7']); assert.deepEqual(put('volume', 90), ['f0 43 73 01 50 04 00 05 5a f7']); assert.deepEqual(put('assign', 17), ['f0 43 73 01 50 04 00 02 11 f7']); assert.deepEqual(put('chordOnly', 127), ['f0 43 73 01 50 04 00 03 7f f7']); assert.deepEqual(put('touch', 9), ['f0 43 73 01 50 04 00 04 09 f7']);
    let r = o.init(); for (const k of ['on', 'speed', 'volume', 'assign', 'chordOnly', 'touch']) for (const m of list(P(k).send(d[P(k).offset], ctx, d))) { assert.equal(def.neverSend(m), null); r = o.receive(Uint8Array.from(m), r); } assert.deepEqual(r.slice(31), d.slice(31));
    for (const m of [[0x51, 4, 0, 0, 2, 0, 3], [0x51, 4, 0, 0, 2, 12, 4], [0x50, 4, 0, 1, 5], [0x50, 4, 0, 2, 2]]) assert.equal(o.receive(Uint8Array.from([0xf0, 0x43, 0x73, 1, ...m, 0xf7]), o.init()), null, hex(m));
  }
  assert.ok(!obj(DEFS['yamaha-cvp-509'], 'panel').params.some((p) => p.key.startsWith('he') && p.group === 'Harmony/Echo'));
});
test('CVP-609, CVP-709, PSR-S950: split points, tap, style channels, pads, speaker, Master Compressor, both ways', () => {
  for (const id of ['yamaha-cvp-609', 'yamaha-cvp-709', 'yamaha-psr-s950']) {
    const def = DEFS[id], cvp = id !== 'yamaha-psr-s950', o = obj(def, 'panel'), P = (k) => o.params.find((x) => x.key === k), d = o.init(), put = (k, v) => { writeParam(d, P(k), v); return list(P(k).send(v, ctx, d)).map(hex)[0]; }, sentAll = [], go = (k, v, m) => { assert.equal(put(k, v), `f0 43 73 01 ${m} f7`); sentAll.push(m); };
    go('splitLeft', 60, '51 00 00 00 03 03 00 3c'); go('splitStyle', 64, '51 00 00 00 03 10 00 40'); assert.equal(readParam(d, P('splitLeft')), 64, 'Left is never below Style'); go('splitLeft', 50, '51 00 00 00 03 03 00 32'); assert.equal(readParam(d, P('splitStyle')), 50); assert.equal(formatParam(P('splitLeft'), 54), 'F#2');
    go('tapSound', 16, '50 05 01 01 10'); assert.equal(formatParam(P('tapSound'), 28), { 'yamaha-cvp-709': 'Brush TapSwl' }[id] ?? 'BRSH TP SWRL'); go('tapVelocity', 99, '50 05 01 02 63'); go('styleChannel1', 0, '51 05 00 00 08 7f 00 7f 7f 7f 7f 7f 7f');
    assert.equal(!!P('padBank'), !cvp); assert.equal(!!P('comp0'), cvp); assert.equal(!!P('speaker'), cvp);
    if (!cvp) { assert.equal(P('padBank').options.length, 127); go('padBank', 2, '51 07 00 00 02 19 01'); }
    else { go('speaker', 2, '50 00 03 00 02'); go('comp5', 70, '50 02 00 05 46'); go('comp0', 3, '50 02 00 00 03'); assert.equal(readParam(d, P('comp5')), 64, 'a preset sets the offsets'); go('comp1', 4, '50 02 00 01 04'); go('comp2', 70, '50 02 00 02 46'); assert.equal(formatParam(P('comp2'), 70), '+6'); go('comp8', 44, '50 02 00 08 2c'); go('comp6', 127, '50 02 00 06 7f'); }
    let r = o.init(); for (const m of sentAll) { const raw = Uint8Array.from(`f0 43 73 01 ${m} f7`.split(' ').map((x) => parseInt(x, 16))); assert.equal(def.neverSend(raw), null, m); const n = o.receive(raw, r); assert.ok(n, m); r = n; } assert.deepEqual(r.slice(38), d.slice(38));
    for (const m of ['51 00 00 00 03 04 00 3c', '51 00 00 00 03 03 00 10', '50 05 01 01 05', '51 05 00 00 04 7f 7f 7f 7f', '50 02 00 0a 05', '50 02 00 02 10', '51 07 00 00 02 7f 7f', '50 00 03 00 03']) assert.equal(o.receive(Uint8Array.from(`f0 43 73 01 ${m} f7`.split(' ').map((x) => parseInt(x, 16))), o.init()), null, m);
    for (const m of ['f0 43 10 47 05 05 00 f7', 'f0 43 1f 47 7f 05 00 f7']) assert.ok(def.neverSend(Uint8Array.from(m.split(' ').map((x) => parseInt(x, 16)))), m);
    for (const m of ['01 52 18 00 00', '01 51 09 00 00 01 01', '7f 01 51 09 00 00 01 00']) assert.ok(def.neverSend(Uint8Array.from(`f0 43 73 ${m} f7`.split(' ').map((x) => parseInt(x, 16)))), m);
  }
  assert.ok(!obj(DEFS['yamaha-cvp-705'], 'panel').params.some((p) => p.key === 'splitLeft'));
});
test('PSR-740: its own blocks, lists and messages', () => {
  const def = DEFS['yamaha-psr740'], X = def._test.X, fx = obj(def, 'effects'), own = (s) => s.split(' ').map((x) => parseInt(x, 16));
  assert.deepEqual(['reverb', 'chorus', 'variation', 'insertion'].map((k) => X.EFFECT_TYPES[k].length), [24, 20, 103, 75]); assert.equal(X.PANEL_OPTIONS.length, 268 + 13); assert.equal(X.KITS.length, 13);
  assert.equal(X.voiceName(0, 117, 88), 'Millenium'); assert.equal(X.voiceName(127, 0, 4), 'Hit Kit'); assert.ok(X.kitNotes(127, 4).some(([n, t]) => n === 54 && t === 'Tambourine Light')); assert.ok(X.kitNotes(127, 4).some(([n, t]) => n === 42 && t === 'Hi-Hat Closed'));
  assert.deepEqual(fx.sections.slice(2).map((s) => s.label), ['DSP', 'DSP 1', 'DSP 2', 'DSP 3', 'DSP 4', 'Master EQ']); assert.ok(!fx.params.some((p) => /DSP 0/.test(`${p.label} ${p.group} ${p.help}`)));
  assert.deepEqual(sent(def, 'effects', 'insert4Part', 64), ['f0 43 10 4c 03 03 0c 40 f7']); assert.deepEqual(sent(def, 'parts', 'p3_72', 0), ['f0 43 10 4c 08 03 72 00 f7']);
  const harmony = byKey(def, 'mic', 'vhType'); assert.equal(harmony.options.length, 50); assert.deepEqual(sent(def, 'mic', 'vhType', 90 * 128 + 29)[0], 'f0 43 10 4c 04 00 00 5a 1d f7');
  assert.deepEqual(sent(def, 'panel', 'section', 0x24), ['f0 43 7e 00 24 7f f7']); assert.deepEqual(sent(def, 'panel', 'notePart', 4), ['f0 43 73 01 11 00 50 01 04 f7']); assert.ok(!obj(def, 'panel').params.some((p) => ['clock', 'root'].includes(p.key)));
  for (const m of ['f0 43 73 01 61 f7', 'f0 43 73 01 60 00 f7', 'f0 43 73 01 02 f7', 'f0 43 73 01 18 f7', 'f0 43 7e 02 31 00 7f 7f f7', 'f0 43 73 4b 1d f7']) assert.ok(def.neverSend(own(m)), m);
  for (const o of def.objects) for (const p of o.params) { if (!p.send) continue; for (const [v] of p.options ?? [[60]]) for (const m of list(p.send(v, ctx, o.init()))) assert.equal(def.neverSend(m), null, hex(m)); }
  const d = obj(def, 'voices').init(); assert.equal(def.neverSend(obj(def, 'voices').sendParam(obj(def, 'voices').params[0], 5, d, ctx)), null);
});
