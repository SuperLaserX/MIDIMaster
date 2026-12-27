// Boss VG-800: parameters, addresses, the chain, assignments, the editor against a demo unit, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as V } from '../js/devices/defs/boss-vg800.js';
import { FX_TYPES, MODEL, MODES, PLACES, validChain } from '../js/devices/defs/boss-vg800-params.js';
import * as D from '../js/devices/defs/boss-vg800-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, dt1, rq1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { identityTakes } from '../js/devices/identify.js';
import { wrongHeaders } from './helpers/roland-header.js';

const ctx = { deviceId: 0x10, names: {} }, U8 = (m) => Uint8Array.from(m), KEYS = ['guitar', 'bass'], SYSTEMS = ['system', 'systemBass'], BOTH = [0, 1];
const obj = (k) => def.objects.find((o) => o.key === k), list = (m) => (m[0] === 0xf0 ? [m] : m), hidden = (p, d) => !!(p.dynamic?.(d, ctx)?.hidden ?? p.hidden);
const get = (p, d) => (p.get ? p.get(d) : readParam(d, p)), set = (p, d, v) => (p.set ? p.set(d, v) : writeParam(d, p, v));
const split = (b) => { const out = []; for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); out.push(U8(b.slice(i, j + 1))); i = j + 1; } return out; };
/** A setting of an object by section, card and label. */
const by = (o, group, label) => { const p = o.params.find((x) => x.group === group && x.label === label); assert.ok(p, `${group} ${label}`); return p; };
const choose = (o, d, group, label, text) => { const p = by(o, group, label), v = p.options.find(([, t]) => t === text); assert.ok(v, text); set(p, d, v[0]); };
const shown = (o, d, group) => o.params.filter((p) => p.group === group && !hidden(p, d)).map((p) => p.label);
function bench() {
  const sim = def.simulate(), sent = [], c = { ...ctx };
  const client = { send: async (b) => { sent.push(b); sim.handle(b); }, request: async (b, o) => { const r = sim.handle(U8(b)).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; } };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}

test('every parameter holds and shows its whole range, and keys are unique', () => {
  let n = 0;
  for (const o of def.objects) {
    const keys = new Set(), d = o.init(ctx); assert.equal(d.length, o.size, o.key); assert.ok(d.every((b) => b < 128));
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); n++; if (p.get) continue;
      const l = p.options?.map(([v]) => v), all = l ?? [p.min, p.max, p.default ?? p.min];
      for (const v of l && l.length > 12 ? [l[0], l.at(-1)] : all) { const e = U8(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, `${o.key} ${p.key} ${v}`); assert.ok(e.every((b) => b < 128)); if (p.format) assert.ok(p.format(v), p.key); if (p.format && p.parse) assert.equal(p.format(p.parse(p.format(v))), p.format(v), `${p.key} ${v}`); }
      const first = readParam(d, p); if (!p.hidden) assert.ok(l ? l.includes(first) : first >= p.min && first <= p.max, `${o.key} ${p.key}: first value ${first}`);
      if (!p.hidden) { assert.ok(p.label && !/~|\*/.test(p.label), p.key); for (const [, t] of p.options ?? []) assert.ok(t !== '' && t !== undefined, p.key); }
    }
  }
  assert.ok(n > 5000, String(n));
});

test('parameters cover every documented byte', () => {
  for (const m of BOTH) for (const [k, L] of [[KEYS[m], V.P[m].MEMORY], [SYSTEMS[m], V.P[m].SYSTEM]]) {
    const used = new Uint8Array(L.size), o = obj(k); for (const p of o.params) used.fill(1, p.offset, p.offset + (p.nibbles || 1));
    assert.deepEqual([...used].flatMap((x, i) => (x ? [] : [`${L.parts.findLast((q) => q.offset <= i).name} ${i}`])), [], k);
  }
});

test('a parameter goes to its own address', () => {
  for (const m of BOTH) for (const [k, L, base] of [[KEYS[m], V.P[m].MEMORY, PLACES.live[m]], [SYSTEMS[m], V.P[m].SYSTEM, PLACES.system[m]]]) {
    const o = obj(k), d = o.init(ctx);
    for (const p of o.params) {
      if (p.readOnly || p.key.startsWith('chain_')) continue;
      const part = L.parts.find((b) => p.offset >= b.offset && p.offset < b.offset + b.size), a = base + part.address + p.offset - part.offset;
      assert.ok(list(p.send(0, ctx, d)).some((x) => { const r = parseDt1(U8(x), MODEL); return r.ok && addrToInt(r.addr) <= a && addrToInt(r.addr) + r.data.length > a; }), `${k} ${p.key}`);
    }
  }
  // the document's own addresses: memories 1 and 150 of both modes, the first value after a gap
  assert.deepEqual([PLACES.user(0, 0), PLACES.user(0, 149), PLACES.user(1, 0), PLACES.user(1, 149)].map((a) => intToAddr(a)), [[0x30, 0, 0, 0], [0x34, 0x54, 0, 0], [0x34, 0x58, 0, 0], [0x39, 0x2c, 0, 0]]);
  assert.deepEqual(intToAddr(PLACES.live[1] + V.P[1].MEMORY.part('LedColor').address), [0x10, 5, 0x49, 0]);
});

test('the chain stays complete with its rows and its divider in order', () => {
  for (const m of BOTH) {
    const P = V.P[m], o = obj(KEYS[m]), d = o.init(ctx), ps = o.params.filter((p) => p.key.startsWith('chain_')), link = by(o, 'SEND/RETURN 1', 'STEREO LINK'), chain = () => Array.from(d.slice(P.CHAIN_AT, P.CHAIN_AT + 26));
    assert.equal(ps.length, 26); assert.ok(validChain(chain()));
    for (let n = 0; n < 400; n++) {
      const p = ps[(n * 7) % 26]; if (n % 20 === 0) { set(link, d, 1 - get(link, d)); assert.ok(validChain(chain(), P.linked(d)), String(n)); }
      const dyn = p.dynamic(d); if (dyn.hidden) continue;
      const v = dyn.options[(n * 5) % dyn.options.length][0]; p.set(d, v); assert.equal(p.get(d), v, p.label); assert.ok(validChain(chain(), P.linked(d)), `${n} ${p.label}`);
    }
    d.fill(0, P.CHAIN_AT, P.CHAIN_AT + 26); assert.ok(validChain(P.chainOf(d)), 'a broken chain is replaced');
    assert.deepEqual(link.send(1, ctx, d).map((x) => parseDt1(U8(x), MODEL).data.length), [26, 1]);
  }
  const c = V.P[0].chainOf(obj('guitar').init(ctx)), swap = (a, b) => { const l = [...c], i = l.indexOf(a), j = l.indexOf(b); [l[i], l[j]] = [l[j], l[i]]; return l; };
  assert.ok(!validChain(swap(19, 21)) && !validChain(swap(23, 24)) && !validChain(swap(22, 6)) && !validChain([...c.slice(1), c[1]]) && validChain(swap(0, 12)));
});

test('only what applies shows: instruments, their types, tuning, FX', () => {
  const g = obj('guitar'), b = obj('bass'), d = g.init(ctx), e = b.init(ctx), cards = (o, x, s) => [...new Set(o.params.filter((p) => p.section === s && !hidden(p, x)).map((p) => p.group))];
  assert.deepEqual(cards(g, d, 'inst'), ['INST', 'E.GUITAR']); assert.deepEqual(shown(g, d, 'E.GUITAR'), ['TYPE', 'PICKUP SELECT', 'VOLUME', 'TONE']);
  const pickups = () => by(g, 'E.GUITAR', 'PICKUP SELECT').dynamic(d).options.map(([, t]) => t);
  choose(g, d, 'E.GUITAR', 'TYPE', 'TE'); assert.deepEqual(pickups(), ['REAR', 'R+F', 'FRONT']); choose(g, d, 'E.GUITAR', 'TYPE', 'LIPS'); assert.ok(pickups().includes('ALL')); choose(g, d, 'E.GUITAR', 'TYPE', 'FRETLESS'); assert.equal(shown(g, d, 'E.GUITAR').length, 10);
  choose(g, d, 'INST', 'INST TYPE', 'ACOUSTIC'); assert.deepEqual(shown(g, d, 'ACOUSTIC'), ['TYPE', 'BODY', 'VOLUME', 'TONE']); choose(g, d, 'ACOUSTIC', 'TYPE', 'SITAR'); assert.deepEqual(shown(g, d, 'ACOUSTIC'), ['TYPE', 'BODY', 'ATTACK', 'PICKUP SELECT', 'SENS', 'COLOR', 'DECAY', 'BUZZ', 'VOLUME', 'TONE']);
  assert.ok(!cards(g, d, 'tune').some((x) => / B($|:)/.test(x)));
  assert.equal(shown(g, d, 'ALT TUNE (A): pitch').length, 7); choose(g, d, 'ALT TUNE (A)', 'TYPE', 'DROP D'); assert.deepEqual(cards(g, d, 'tune'), ['ALT TUNE (A)', 'STR BEND (A)', '12STR']); choose(g, d, 'ALT TUNE (A)', 'MODE', 'HARMONY'); assert.deepEqual(shown(g, d, 'ALT TUNE (A)'), ['ON/OFF', 'MODE', 'HARMONY']); choose(g, d, 'ALT TUNE (A)', 'HARMONY', 'USER'); assert.equal(shown(g, d, 'HARMONY (A): USER scale').length, 12);
  choose(g, d, 'INST', 'INST TYPE', 'DUAL GTR'); assert.deepEqual(cards(g, d, 'inst'), ['INST', 'DUAL GTR', 'A: electric guitar', 'B: electric guitar']); choose(g, d, 'DUAL GTR', 'B:TYPE', 'RESO'); choose(g, d, 'DUAL GTR', 'A:TYPE', 'FRETLSS B');
  assert.deepEqual(cards(g, d, 'inst'), ['INST', 'DUAL GTR', 'A: electric bass', 'B: acoustic guitar']); assert.deepEqual(shown(g, d, 'B: acoustic guitar'), ['RESONANCE', 'SUSTAIN', 'VOLUME', 'TONE']); assert.equal(shown(g, d, 'A: electric bass').length, 8); assert.ok(cards(g, d, 'tune').includes('ALT TUNE B'));
  choose(g, d, 'INST', 'INST TYPE', 'SYNTH'); assert.deepEqual(cards(g, d, 'inst'), ['INST', 'SYNTH', 'GR-300']); choose(g, d, 'SYNTH', 'TYPE', 'ORGAN'); assert.deepEqual(cards(g, d, 'inst'), ['INST', 'SYNTH', 'ORGAN']); assert.ok(!cards(g, d, 'tune').includes('12STR'));
  choose(b, e, 'E.BASS', 'TYPE', 'VIOLIN'); assert.deepEqual(shown(b, e, 'E.BASS'), ['TYPE', 'MASTER VOLUME', 'REAR VOLUME', 'FRONT VOLUME', 'TREBLE ON', 'BASS ON', 'RHYTHM/SOLO']); choose(b, e, 'E.BASS', 'TYPE', 'RICK'); assert.deepEqual(shown(b, e, 'E.BASS'), ['TYPE', 'MASTER VOLUME', 'REAR VOLUME', 'FRONT VOLUME', 'REAR TONE', 'FRONT TONE', 'PU SELECT']);
  for (const m of BOTH) for (const n of [1, 2, 3]) { const o = obj(KEYS[m]), x = o.init(ctx); for (const { name } of FX_TYPES) { choose(o, x, `FX${n}`, 'TYPE', name); assert.deepEqual([...new Set(cards(o, x, `fx${n}`).map((c) => c.replace(/:.*/, '')))], [`FX${n}`, name]); assert.ok(o.params.filter((p) => p.section === `fx${n}` && !hidden(p, x)).length > 4, name); } }
  const x = g.init(ctx); choose(g, x, 'FX1', 'TYPE', 'DELAY'); choose(g, x, 'DELAY', 'TYPE', 'TWIST'); assert.deepEqual(shown(g, x, 'DELAY'), ['TYPE', 'EFFECT LEVEL', 'TRIGGER', 'MODE', 'RISE TIME', 'FALL TIME', 'CARRY OVER']); choose(g, x, 'DELAY', 'TYPE', 'DUAL-S'); assert.equal(shown(g, x, 'DELAY: 2').length, 4);
  assert.equal(FX_TYPES.length, D.LISTS[D.BLOCKS.FxCommon[1][6]].split('|').length);
});

test('assignments: every target with its own range, sent whole', () => {
  for (const m of BOTH) {
    const { P } = V, o = obj(KEYS[m]), d = o.init(ctx), ps = o.params.filter((p) => p.group === 'Assign 3'), q = (l) => ps.find((p) => p.label === l), target = q('TARGET'), lo = q('MIN'), hi = q('MAX');
    for (const [t, x] of P[m].TARGETS) {
      target.set(d, t); assert.equal(target.get(d), t); assert.ok(target.dynamic(d).options.some(([y]) => y === t));
      const r = lo.dynamic(d); if (r.hidden) { assert.match(x.label, /^(MIDI PC#|BPM TAP)$/); continue; }
      const v = [readParam(d, lo), readParam(d, hi)]; assert.deepEqual(v, [r.min, r.max], `${m} ${t}`); for (const y of v) assert.ok(r.options ? r.options.some(([z]) => z === y) : r.format(y), `${t}`);
      if (x.part) { const part = P[m].MEMORY.part(x.part), p = o.params.find((z) => z.offset === part.offset + x.row[0]); assert.ok(p, `${x.category} ${x.label}`); }
    }
    for (const p of ps) assert.equal(parseDt1(U8(p.send(0, ctx, d)), MODEL).data.length, 28);
    q('ACTIVE FROM').set(d, 120); q('ACTIVE TO').set(d, 5); assert.ok(readParam(d, q('ACTIVE FROM')) < readParam(d, q('ACTIVE TO')));
  }
  assert.deepEqual(V.P.map((p) => [p.TARGETS.size, Math.max(...p.TARGETS.keys())]), [[1339, 1338], [1350, 1349]]);
});

test('the editor reads, selects, stores and edits a demo unit', async () => {
  for (const m of BOTH) {
    const { sim, api, sent } = bench(), o = obj(KEYS[m]), nameOf = o.name, M = MODES[m].toUpperCase(); sim.state.unit[0] = m;
    const d = await o.fetch(api); assert.equal(nameOf(d), `${M} DEMO 1`); assert.equal(nameOf(await o.slots.fetch(api, 0, 41)), `${M} DEMO 42`); assert.equal(await o.slots.fetchName(api, 0, 149), `${M} DEMO 150`); assert.equal(sent.length, 0);
    await o.slots.play(api, 0, 100); assert.equal(nameOf(await o.fetch(api)), `${M} DEMO 101`); assert.deepEqual(Array.from(sent[0].slice(7, 13)), [0, m ? 4 : 0, 0x2a, 0, 6, 4]);
    await assert.rejects(obj(KEYS[1 - m]).slots.play(api, 0, 1), /mode first/);
    const e = o.setName(U8(d), 'My sound'); for (const x of o.slots.store(0, 98, ctx, e)) { assert.ok(x.length <= 256); sim.handle(U8(x)); }
    assert.ok(await o.slots.stored(api, 0, 98, e)); assert.ok(!await o.slots.stored(api, 0, 97, e));
    for (const [i, q] of o.params.entries()) {
      if (i % 11 || q.key.startsWith('chain_') || q.key.startsWith('name_')) continue;
      const opts = q.dynamic?.(d, ctx)?.options ?? q.options, last = opts ? opts.at(-1)[0] : q.max; set(q, d, last); for (const x of list(q.send(last, ctx, d))) sim.handle(U8(x));
    }
    const live = await o.fetch(api); o.setName(live, nameOf(d)); assert.deepEqual(live, d);
    const s = obj(SYSTEMS[m]), sd = await s.fetch(api), number = PLACES.system[m] + V.NUMBER_AT; assert.equal(readParam(sd, s.params.find((p) => p.label === 'MEMORY')), 100);
    assert.ok(s.sendAll.build(sd, ctx).every((x) => { const r = parseDt1(U8(x), MODEL), a = addrToInt(r.addr); return a + r.data.length <= number || a >= number + 2; }), 'the memory number is not sent');
    s.nameField[9].set(sd, 'My GK-5'); for (const x of list(s.nameField[9].send(sd, ctx))) sim.handle(U8(x)); assert.deepEqual(await s.fetch(api), sd); assert.equal(by(s, 'Unit', 'GK SET').dynamic(sd).options[9][1], 'SET10: My GK-5');
  }
  const { api } = bench(), u = obj('unit'), ud = await u.fetch(api); assert.deepEqual(u.sendAll.build(ud, ctx).map((x) => addrToInt(parseDt1(U8(x), MODEL).addr)), [PLACES.common + 1], 'the mode is not sent'); assert.ok(u.params[0].readOnly);
});

test('.syx, complete dump, library and what is not sent', () => {
  const { sim } = bench(), all = [];
  for (const o of def.objects) { const d = o.init(ctx), back = o.fromSyx(split(o.toSyx(d, ctx))); assert.deepEqual(back, d, o.key); }
  for (const s of def.fullDump) { const got = list(s.bytes(ctx)).flatMap((x) => sim.handle(U8(x))); assert.ok(got.every(s.accept) && s.expect(got) && !s.expect(got.slice(1)), s.label); all.push(...got); }
  const items = def.libraryItems(all), n = (k) => items.filter((x) => x.object === k).length;
  assert.deepEqual([...KEYS, ...SYSTEMS, 'unit', null].map(n), [151, 151, 1, 1, 1, 0]); assert.equal(items.find((x) => x.key === 'p1.149').name, 'BASS DEMO 150');
  const no = all.filter((x) => def.skipOnSend(x) !== null); assert.equal(no.length, 1); assert.match(def.skipOnSend(no[0]), /mode/); assert.ok(all.every(def.recognise));
  const say = (a, b = [1]) => dt1(MODEL, 0x10, a, b); assert.ok([say([0x7f, 0, 1, 0]), say([0, 0x0c, 0, 0]), say([0x39, 0x30, 0, 0]), say([0x10, 0, 0, 5]), rq1(MODEL, 0x10, [0x7f, 0, 0, 0], 1)].every((x) => def.skipOnSend(x)));
  const bad = say([0x10, 0, 0, 0], [1]); bad[bad.length - 2] ^= 1; assert.match(def.skipOnSend(bad), /checksum/);
});

test('whole messages: another model, maker or device ID is not taken', () => {
  const reply = U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 4, 6, 1, 0, 0, 1, 0, 0, 0xf7]), other = U8(reply); other[6] = 0x4f; assert.ok(identityTakes({ sysex: '41' }, def, reply) && !identityTakes({ sysex: '41' }, def, other));
  const at = V.P[0].MEMORY.part('Master').address, addr = intToAddr(PLACES.live[0] + at), ask = rq1(MODEL, 0x10, addr, 16), put = dt1(MODEL, 0x10, addr, [66]), i = V.P[0].NAME_AT;
  assert.equal(def.simulate().handle(U8(ask)).length, 1); { const s = def.simulate(); s.handle(U8(put)); assert.equal(s.state.live[0][i], 66); }
  for (const [what, x] of wrongHeaders(ask, MODEL).slice(0, 5)) assert.ok(!(def.simulate().handle(x) ?? []).length, what);
  for (const [what, x] of wrongHeaders(put, MODEL)) { const s = def.simulate(), b = U8(s.state.live[0]); s.handle(x); assert.deepEqual(s.state.live[0], b, what); }
});

test('shared model: exact between units, the common parts between the modes, sensible from another unit', () => {
  for (const m of BOTH) {
    const o = obj(KEYS[m]), other = obj(KEYS[1 - m]), d = o.init(ctx), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c).data, d);
    choose(o, d, 'FX2', 'TYPE', 'ROTARY'); choose(o, d, 'DELAY 1', 'TYPE', 'PAN'); const x = other.fromCommon(o.toCommon(o.setName(d, 'Moved')));
    assert.equal(other.name(x.data), 'Moved'); assert.equal(FX_TYPES[get(by(other, 'FX2', 'TYPE'), x.data)].name, 'ROTARY'); assert.equal(get(by(other, 'DELAY 1', 'TYPE'), x.data), 3); assert.match(x.report.dropped.join(), /instrument/);
    const fx = { dynamics: { type: 'compressor', level: 1 }, distortion: { type: 'MUFF FUZ', drive: 0.5, level: 1 }, eq: { type: 'EQ', bands: [{ kind: 'lowshelf', gain: 6, hz: 100 }, { kind: 'peak', gain: -4, hz: 1000, q: 2 }] }, modulation: { type: 'Phaser', rate: 0.4, depth: 0.7, level: 0.9 }, pitch: { type: 'Pitch shifter', cents: 700, level: 0.5 }, delay: { type: 'Delay', ms: 1500, feedback: 0.3, level: 0.5 }, reverb: { type: 'Plate', seconds: 3.2, preDelayMs: 40, level: 0.35 } };
    const { data, report } = o.fromCommon({ name: 'From else', kind: 'effect', effects: fx }); assert.equal(o.name(data), 'From else'); assert.deepEqual(report.dropped, []);
    const e = o.toCommon(data).effects; assert.deepEqual([e.distortion.type, e.distortion.drive, e.modulation, e.pitch.cents, e.delay.ms, e.delay.feedback, e.reverb.type, e.reverb.seconds, e.reverb.preDelayMs], ['MUFF FUZ', 0.5, { type: 'Phaser', rate: 0.4, depth: 0.7, level: 0.9 }, 700, 1500, 0.3, 'PLATE', 3.2, 40]);
    assert.deepEqual(e.eq.bands.map((b) => b.gain), [6, 0, -4, 0]); assert.equal(e.eq.bands[2].hz, 1000); assert.match(V.T[m].summary(data), /COMPRESSOR.*PHASER|PHASER.*COMPRESSOR/);
  }
});
