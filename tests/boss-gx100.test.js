// Boss GX-100 and GX-10: the whole address map, assignments, the chain, the editor against a demo unit, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gx100, { _test as T100 } from '../js/devices/defs/boss-gx100.js';
import gx10, { _test as T10 } from '../js/devices/defs/boss-gx10.js';
import { FX_TYPES, FX_COUNT, FX_VALUES, MODEL, LAST_TARGET, settingsOf, chainItems, withOrder } from '../js/devices/defs/boss-gx100-params.js';
import * as D from '../js/devices/defs/boss-gx100-data.js';
import { nameOf, setName } from '../js/devices/defs/boss-gx100-translate.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, dt1, rq1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { identityTakes } from '../js/devices/identify.js';
import { wrongHeaders } from './helpers/roland-header.js';

const UNITS = [['GX-100', gx100, T100], ['GX-10', gx10, T10]], ctx = { deviceId: 0x10, names: {} }, U8 = (m) => Uint8Array.from(m), range = (n) => Array.from({ length: n }, (_, i) => i);
const obj = (def, k) => def.objects.find((o) => o.key === k), list = (m) => (!m ? [] : m[0] === 0xf0 ? [m] : m), view = (p, d) => ({ ...p, ...p.dynamic?.(d, ctx) }), hidden = (p, d) => !!view(p, d).hidden;
const get = (p, d) => (p.get ? p.get(d) : readParam(d, p)), set = (p, d, v) => (p.set ? p.set(d, v) : writeParam(d, p, v));
const split = (b) => { const out = []; for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); out.push(U8(b.slice(i, j + 1))); i = j + 1; } return out; };
function bench(def) {
  const sim = def.simulate(), sent = [], c = { ...ctx };
  const client = { send: async (b) => { sent.push(b); sim.handle(b); }, request: async (b, o) => { const r = sim.handle(U8(b)).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; } };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}
/** Every value of a parameter that can be shown; a few of a long range. */
const values = (p) => { const l = p.options?.map(([v]) => v); return l ? (l.length > 20 ? [l[0], l[1], l.at(-1)] : l) : [p.min, p.max, p.default ?? p.min, p.max > p.min ? p.min + 1 : p.min]; };

test('the sizes and the texts are those of the document', () => {
  const size = (b) => { const r = D.BLOCKS[b].at(-1); return r[0] + r[1]; };
  assert.deepEqual(Object.fromEntries(Object.keys(D.BLOCKS).map((b) => [b, size(b)])), { SystemCommon: 0x2d, SystemControl: 0x66, SystemMidi: 0x15, SysteminputSetting: 0x12, SystemGlobalEq: 0x1b, MemoryCommon: 129, MemoryLed: 0x1c, Assign: 0x2d, SystemEfct: 2, SystemInOut: 0x0d, SystemPitch: 7, MemoryEfct: 0x3e, MemoryFxItem: 179 });
  for (const [b, rows] of Object.entries(D.BLOCKS)) { let end = 0; for (const [at, n, min, max, , spec] of rows) { assert.equal(at, end, b); end += n; assert.ok(max < 16 ** n || n === 1, b); if (typeof spec === 'number') assert.equal(D.LISTS[spec].split('|').length, max - min + 1, b); } }
  assert.deepEqual([FX_TYPES.length, FX_TYPES[0], FX_TYPES[54], FX_TYPES[82]], [83, 'AC GUITAR SIMULATOR', 'BASS WAH', 'AUTO WAH']);
  let next = 0; for (const [name, first, l] of D.TARGETS) { assert.equal(first, next, name); next += l.split('|').length; } assert.equal(next - 1, 740); assert.equal(LAST_TARGET, 740);
  assert.deepEqual(FX_TYPES.filter((_t, i) => !settingsOf(i).length), ['SPLITTER'], 'every other effect has its settings in the list of targets');
});

test('every parameter holds and shows its whole range, and keys are unique', () => {
  for (const [name, def] of UNITS) for (const o of def.objects) {
    const keys = new Set(), d = o.init(ctx); assert.equal(d.length, o.size); assert.ok(d.every((b) => b < 128));
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); assert.ok(p.label && p.group && o.sections.some((s) => s.key === p.section), p.key);
      if (p.key.startsWith('chain_')) continue;
      for (const v of values(p)) { const e = U8(d); set(p, e, v); assert.equal(get(p, e), v, `${name} ${o.key} ${p.key} ${v}`); assert.ok(e.every((b) => b < 128)); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, p.key); }
      const l = view(p, d).options?.map(([v]) => v), first = get(p, d); if (!hidden(p, d)) assert.ok(l ? l.includes(first) : first >= p.min && first <= p.max, `${name} ${p.key}: first value ${first}`);
      for (const [, t] of p.options ?? []) assert.ok(t !== '' && !/\\|_/.test(t), `${p.key} ${t}`); assert.ok(!/\(GX-|\\/.test(p.label), p.label);
    }
  }
});

test('the parameters cover every documented byte, and each goes to its own address', () => {
  for (const [name, def, { P }] of UNITS) for (const [k, L] of [['patch', P.PATCH], ['system', P.SYSTEM]]) {
    const used = new Uint8Array(L.size), o = obj(def, k), d = o.init(ctx);
    for (const p of o.params) {
      if (p.key.startsWith('chain_')) continue;
      used.fill(1, p.offset, p.offset + (p.nibbles || 1)); if (p.hidden || !p.send) continue;
      const b = L.parts.find((x) => p.offset >= x.offset && p.offset < x.offset + x.size), a = b.address + p.offset - b.offset, msgs = list(p.send(0, ctx, d)).map((m) => parseDt1(U8(m), MODEL));
      assert.ok(msgs.every((m) => m.ok && P && m.data.length <= 128) && msgs.some((m) => addrToInt(m.addr) <= a && addrToInt(m.addr) + m.data.length > a), `${name} ${p.key}`);
    }
    if (k === 'patch') used.fill(1, P.PATCH.at('led') + 20, P.PATCH.at('led') + 28); // the switch state: 12 of 32 bits are in use
    assert.equal(used.indexOf(0), -1, `${name} ${k}`);
  }
  const { P } = T100, address = (n) => intToAddr(P.PATCH.part(n).address);
  assert.deepEqual([address('common'), address('led'), address('assign 1'), address('assign 20'), address('efct'), address('fx 1'), address('fx 20')], [[16, 0, 0, 0], [16, 0, 1, 0x40], [16, 0, 2, 0], [16, 0, 0x0b, 0x40], [16, 0, 0x0f, 0], [16, 0, 0x11, 0], [16, 0, 0x37, 0]]);
  assert.deepEqual([0, 1, 199].map((i) => intToAddr(P.userParts(i)[0].address)), [[0x20, 0, 0, 0], [0x20, 6, 0, 0], [0x29, 0x2a, 0, 0]]);
  assert.deepEqual(['input 1', 'input 10', 'eq', 'map 1', 'map 3'].map((n) => intToAddr(P.SYSTEM.part(n).address)), [[0, 0, 0x61, 0], [0, 0, 0x6a, 0], [0, 0, 0x6b, 0], [0, 0x10, 0, 0], [0, 0x10, 8, 0]]);
});

test('what only one model has is shown on that model', () => {
  const shown = (def) => { const o = obj(def, 'system'), d = o.init(ctx); return new Map(o.params.filter((p) => !hidden(p, d)).map((p) => [`${p.group}: ${p.label}`, p])); }, a = shown(gx100), b = shown(gx10), only = (x, y) => [...x.keys()].filter((k) => !y.has(k));
  assert.deepEqual(only(a, b), ['MIDI: SYNC CLOCK', 'MIDI: USB IN THRU']); assert.deepEqual(only(b, a), ['Two switches together: DOWN & UP', 'Two switches together: UP & CTL 1']);
  const [m, n] = [a, b].map((x) => x.get('Mode: CONTROL MODE').options.length); assert.deepEqual([m, n], [2, 4]);
  for (const [x, last, count] of [[a, 'P25', 75], [b, 'P33', 99]]) { const p = x.get('Banks: BANK EXTENT MAX'); assert.equal(p.options.length, count); assert.equal(p.options.at(-1)[1], last); }
  for (const [name, def] of UNITS) { const o = obj(def, 'system'), d = o.init(ctx), [lo, hi] = ['MIN', 'MAX'].map((e) => shown(def).get(`Banks: BANK EXTENT ${e}`)); hi.set(d, 5); lo.set(d, 9); assert.deepEqual([lo.get(d), hi.get(d)], [9, 9], name); const s = list(lo.send(9, ctx, d)); assert.equal(s.length, 1); assert.deepEqual(Array.from(parseDt1(U8(s[0]), MODEL).data), [9, 9], 'both ends together'); }
  const label = (T) => [0, 197, 198, 199, 200, 298, 299].map(T.P.numberLabel); assert.deepEqual(label(T100), ['U01-1', 'U50-2', 'U50-3', 'U50-4', 'P01-1', 'P25-3', 'P25-4']); assert.deepEqual(label(T10), ['U01-1', 'U66-3', 'not in use', 'not in use', 'P01-1', 'P33-3', 'not in use']);
  assert.deepEqual([obj(gx100, 'system'), obj(gx10, 'system')].map((o) => o.params.find((p) => p.key === 'map1_0').options.length), [300, 297]);
});

test('assignments go whole, with every target and with values the unit takes', () => {
  for (const [name, def, { P }] of UNITS) {
    const o = obj(def, 'patch'), d = o.init(ctx), ps = o.params.filter((p) => p.group === 'Assign 7'), by = (l) => ps.find((p) => p.label === l), effect = by('EFFECT'), setting = by('SETTING'), lo = by('ACT RANGE LO'), hi = by('ACT RANGE HI');
    for (const p of ps) { const m = list(p.send(0, ctx, d)); assert.equal(m.length, 1); const x = parseDt1(U8(m[0]), MODEL); assert.deepEqual([intToAddr(P.PATCH.part('assign 7').address), 45], [x.addr, x.data.length], p.key); }
    const seen = new Set(); for (const [g] of effect.options) { effect.set(d, g); assert.equal(effect.get(d), g); for (const [t] of view(setting, d).options) { setting.set(d, t); assert.equal(setting.get(d), t); assert.equal(effect.get(d), g); seen.add(t); } } assert.equal(seen.size, 741, name);
    setting.set(d, 56); assert.equal(view(by('TARGET MIN'), d).min, -32768); set(by('TARGET MAX'), d, 100); const at = P.PATCH.at('assign 7'); assert.deepEqual(Array.from(d.slice(at + 10, at + 14)), [8, 0, 6, 4], 'the example of the document: 100 is 32868');
    setting.set(d, P.PC_TARGET); assert.deepEqual([get(by('TARGET MIN'), d), get(by('TARGET MAX'), d), view(by('TARGET MAX'), d).max], [0, 1, 1]);
    lo.set(d, 9000); hi.set(d, 12); assert.ok(lo.get(d) <= hi.get(d)); hi.set(d, 1); lo.set(d, 16382); assert.ok(lo.get(d) <= hi.get(d)); set(by('MIDI BANK MSB'), d, 3); set(by('MIDI BANK LSB'), d, 4); by('MIDI BANK MSB').set(d, 0); assert.equal(get(by('MIDI BANK LSB'), d), 0);
    assert.ok(!o.params.find((p) => p.label === 'EFFECT' && p.group === 'Knob 1').options.some(([, t]) => t === 'MIDI'), 'a knob has no MIDI targets');
    set(by('SOURCE'), d, 19); assert.ok(!hidden(by('WAVEFORM'), d) && hidden(by('INTERNAL PEDAL TIME'), d)); set(by('SOURCE'), d, 18); assert.ok(hidden(by('WAVEFORM'), d) && !hidden(by('INTERNAL PEDAL TIME'), d));
  }
});

test('the chain: order, single links, and no loop goes to the unit', () => {
  const c = new Uint8Array(50); assert.deepEqual(chainItems(c), []); assert.deepEqual(chainItems(withOrder(c, [4, 48, 0])), [4, 48, 0]);
  for (const [name, def, { P }] of UNITS) {
    const o = obj(def, 'patch'), d = o.init(ctx), P1 = (k) => P.byKey.get(k), link = (i) => P1(`efct_${13 + i}`); d.set(withOrder(c, [3, 7, 1, 40]), P.CHAIN);
    const places = o.params.filter((p) => p.key.startsWith('chain_')); assert.equal(places.filter((p) => !hidden(p, d)).length, 4, name);
    set(P1('chain_0'), d, 40); assert.deepEqual(P.itemsOf(d), [40, 3, 7, 1]); set(P1('chain_3'), d, 3); assert.deepEqual(P.itemsOf(d), [40, 7, 1, 3]); set(P1('chain_1'), d, 22); assert.deepEqual(P.itemsOf(d), [40, 7, 1, 3], 'an item outside the chain is not put in');
    const sent = list(link(3).send(0, ctx, d)); assert.equal(sent.length, 1); assert.equal(parseDt1(U8(sent[0]), MODEL).data.length, 50);
    set(link(3), d, 40); assert.equal(P.itemsOf(d), null); assert.equal(link(3).send(40, ctx, d), null); assert.match(link(3).after(d), /loop/); assert.ok(places.every((p) => hidden(p, d)));
    set(link(3), d, -1); assert.deepEqual(P.itemsOf(d), [40, 7, 1, 3]);
  }
});

test('an FX item: type, state and 44 typed values', () => {
  for (const [name, def, { P }] of UNITS) {
    const o = obj(def, 'patch'), d = o.init(ctx);
    for (let n = 1; n <= FX_COUNT; n++) { const l = o.params.filter((p) => p.section === `fx${n}`); assert.equal(l.length, 3 + FX_VALUES); const v = l.at(-1); set(v, d, -20000); assert.deepEqual(Array.from(d.slice(v.offset, v.offset + 4)), [3, 1, 14, 0]); assert.equal(readParam(d, v), -20000); }
    const note = o.groupInfo['Settings of FX 5'].note; P.setFx(d, 5, FX_TYPES.indexOf('X-COMP'), true); assert.match(note(d), /X-COMP has: ATTACK, LEVEL, TONE, RATIO, DIRECT MIX, SUSTAIN\. Roland does not say/, name); P.setFx(d, 5, FX_TYPES.indexOf('SPLITTER'), true); assert.match(note(d), /no settings/);
  }
});

test('the editor reads, selects, stores and edits a demo unit', async () => {
  for (const [name, def, { P }] of UNITS) {
    const { sim, api, sent } = bench(def), o = obj(def, 'patch'), d = await o.fetch(api), s = o.slots, last = s.count(0) - 1;
    assert.equal(nameOf(d), 'DEMO 1'); assert.equal(nameOf(await s.fetch(api, 0, 41)), 'DEMO 42'); assert.equal(await s.fetchName(api, 0, last), `DEMO ${last + 1}`); assert.equal(sent.length, 0, 'user memories are read without choosing them');
    assert.deepEqual([s.count(0), s.count(1), s.writable(0), s.writable(1)], name === 'GX-100' ? [200, 100, true, false] : [198, 99, true, false]); assert.ok(s.scanNote(1) && !s.scanNote(0));
    assert.equal(nameOf(await s.fetch(api, 1, 3)), 'PRESET 4'); assert.deepEqual(Array.from(sent[0].slice(9, 17)), [0, 0, 0, 0, 0, 0, 12, 11]); await s.play(api, 0, 150); assert.equal(nameOf(await o.fetch(api)), 'DEMO 151');
    const e = setName(U8(d), 'My sound'); for (const x of s.store(0, last, ctx, e)) { assert.ok(x.length <= 128 + 15); sim.handle(U8(x)); } assert.ok(await s.stored(api, 0, last, e)); assert.ok(!await s.stored(api, 0, last - 1, e));
    assert.equal(s.storeQuestion(0, 1, ctx, e), null); assert.match(s.storeQuestion(0, 1, ctx, o.init(ctx)), /no effects/); assert.equal(o.sendAll.memory, false);
    for (const x of o.sendAll.build(d, ctx)) sim.handle(U8(x)); assert.deepEqual(await o.fetch(api), d);
    for (const [i, q] of o.params.entries()) { if (i % 7 || q.key.startsWith('chain_') || q.section === 'links' || !q.send || hidden(q, d)) continue; const w = view(q, d), v = w.options ? w.options.at(-1)[0] : w.max; set(q, d, v); for (const x of list(q.send(v, ctx, d))) sim.handle(U8(x)); }
    assert.deepEqual(await o.fetch(api), d, 'every change arrives');
    const y = obj(def, 'system'), sd = await y.fetch(api); assert.deepEqual(Array.from(sd.slice(0, 4)), [0, 0, 9, 6]);
    assert.ok(y.sendAll.memory && y.sendAll.question() && y.sendAll.build(sd, ctx).every((x) => addrToInt(parseDt1(U8(x), MODEL).addr) >= 4), 'the memory number is not sent'); assert.equal(y.nameField.length, 10);
    for (const q of y.params) { if (!q.send || hidden(q, sd)) continue; const w = view(q, sd), v = w.options ? w.options.at(-1)[0] : w.max; set(q, sd, v); for (const x of list(q.send(v, ctx, sd))) sim.handle(U8(x)); } assert.deepEqual(await y.fetch(api), sd); assert.ok(P);
  }
});

test('.syx, complete dump, library and what is not sent', () => {
  for (const [name, def] of UNITS) {
    const { sim } = bench(def), all = [];
    for (const k of ['patch', 'system']) { const o = obj(def, k), d = o.init(ctx); assert.deepEqual(o.fromSyx(split(o.toSyx(d, ctx))), d, k); }
    for (const s of def.fullDump) { const got = list(s.bytes(ctx)).flatMap((x) => sim.handle(U8(x))); assert.ok(got.every(s.accept) && s.expect(got) && !s.expect(got.slice(1)), s.label); all.push(...got); }
    const items = def.libraryItems(all), users = name === 'GX-100' ? 200 : 198; assert.deepEqual([items.filter((x) => x.object === 'patch').length, items.filter((x) => x.object === 'system').length], [users + 1, 1]); assert.equal(items.find((x) => x.key === `user.${users - 1}`).name, `DEMO ${users}`);
    assert.ok(all.every((x) => def.skipOnSend(x) === null && def.recognise(x)));
    const say = (a, b = [1]) => dt1(MODEL, 0x10, a, b), old = [[0, 0x20, 0, 3], [0, 0x20, 0, 0x40], [0x7f, 0, 1, 0], [0, 0, 0x7f, 0], [0x10, 6, 0, 0], [0x29, 0x30, 0, 0], [0x30, 0, 0, 0]]; assert.ok(old.every((a) => def.skipOnSend(say(a)))); assert.ok(def.skipOnSend(rq1(MODEL, 0x10, [0x7f, 0, 0, 0], 1)));
    assert.equal(!!def.skipOnSend(say([0x29, 0x2a, 0, 0])), name === 'GX-10', 'memory 200 is not in use on the GX-10');
    const bad = say([0x10, 0, 0, 0], [65]); bad[bad.length - 2] ^= 1; assert.match(def.skipOnSend(bad), /checksum/);
  }
});

test('whole messages: another model, maker or device ID is not taken; the identity reply tells the models apart', () => {
  const reply = (nn) => U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x0b, 4, 0, 0, nn, 0, 1, 0, 0xf7]), takes = (def, r) => identityTakes({ sysex: '41' }, def, r);
  assert.deepEqual([0, 1].map((n) => [takes(gx100, reply(n)), takes(gx10, reply(n))]), [[true, false], [false, true]]);
  for (const [, def] of UNITS) {
    const ask = rq1(MODEL, 0x10, [0x10, 0, 0, 0], 16), put = dt1(MODEL, 0x10, [0x10, 0, 0, 0], [66]);
    assert.equal(def.simulate().handle(U8(ask)).length, 1); { const s = def.simulate(); s.handle(U8(put)); assert.equal(s.state.live[0], 66); }
    for (const [what, m] of wrongHeaders(ask, MODEL).slice(0, 5)) assert.ok(!(def.simulate().handle(m) ?? []).length, what);
    for (const [what, m] of wrongHeaders(put, MODEL)) { const s = def.simulate(), b = U8(s.state.live); s.handle(m); assert.deepEqual(s.state.live, b, what); }
  }
});

test('shared model: exact between the two models, the kinds of effects for others, and what is lost is said', () => {
  const o = obj(gx100, 'patch'), q = obj(gx10, 'patch'), d = o.init(ctx), type = (n) => FX_TYPES.indexOf(n), { P, T } = T100;
  setName(d, 'Shared'); for (const [i, n] of ['COMPRESSOR', 'NOISE SUPPRESSOR', 'X-OD', 'PRIME CHORUS', 'SPACE ECHO', 'REVERB PLUS'].entries()) P.setFx(d, i + 1, type(n), true); P.setFx(d, 9, type('FUZZ'), false);
  const c = o.toCommon(d), e = c.effects; assert.deepEqual(q.fromCommon(c).data, d); assert.match(T.summary(d), /^COMPRESSOR, NOISE SUPPRESSOR, X-OD/);
  assert.deepEqual([e.dynamics.stages.map((s) => s.type), e.distortion.type, e.modulation.type, e.delay.type, e.reverb.type], [['compressor', 'gate'], 'Overdrive', 'Chorus', 'Delay', 'Reverb']);
  const r = q.fromCommon({ name: 'From else', effects: { delay: { type: 'Delay', ms: 300, level: 0.5 }, reverb: { type: 'Hall', level: 0 } } }); assert.equal(nameOf(r.data), 'From else'); assert.equal(r.report.dropped.length, 1); assert.match(r.report.dropped[0], /^Delay:/);
});
