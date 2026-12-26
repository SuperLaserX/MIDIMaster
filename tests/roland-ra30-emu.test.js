// Roland RA-30: the editor against the unit's own OS (tools/roland/ra/ra30.mjs). Every kind of message the editor sends goes in at the
// MIDI port and the unit's memory is compared; the demo unit must keep and answer what the unit does. Skipped without its ROM or tools/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { GS, SC, emptySong, _test as T } from '../js/devices/defs/roland-ra30.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { dt1, rq1 } from '../js/core/midi/roland.js';
import { wrongHeaders } from './helpers/roland-header.js';

const TOOL = new URL('../tools/roland/ra/ra30.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const opts = tool?.haveRom() ? {} : { skip: 'the RA-30 ROM or tools/ are not here' };
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), chars = (s) => Array.from(s, (c) => c.charCodeAt(0));
const obj = (key) => def.objects.find((o) => o.key === key);
const AREAS = {
  gsSystem: (m) => m.sram.slice(0, 72), gsParts: (m) => m.sram.slice(72, 1864),
  gsDrums: (m) => { const d = new Uint8Array(1816); for (const k of [0, 1]) d.set(m.sram.subarray(0x848 + k * 0x48c, 0x848 + k * 0x48c + 908), k * 908); return d; },
};
const KEYS = Object.keys(AREAS), SIM = { gsSystem: 'system', gsParts: 'parts', gsDrums: 'drums' };
const packets = (o) => { const out = []; let c = null; for (const b of o) { if (b > 0xf7) continue; if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { out.push(u8(c)); c = null; } } return out; };
function unit() {
  const m = tool.powered();
  const feed = (raw, after = 2e5) => { m.out = []; m.midi(Array.from(raw), { after }); };
  const ask = (raw) => { feed(raw, 3e5); for (let n = -1, still = 0; still < 12;) { const c = m.out.filter((x) => x < 0xf8).length; still = c === n ? still + 1 : 0; n = c; m.run(1e5); } return packets(m.out); };
  const client = { request: async (raw, { collect, complete }) => { for (const r of ask(raw)) collect({ raw: r }, r); if (!complete()) throw new Error('No reply'); } };
  const same = (key, d, what) => { const x = AREAS[key](m); if (hex(x) !== hex(d)) assert.fail(`${key} ${what}: ${Array.from(x, (v, i) => (v === d[i] ? '' : `${i}: unit ${v} editor ${d[i]}`)).filter(Boolean).slice(0, 8).join(', ')}`); };
  return { m, feed, ask, api: { g: { client, objectData: {} }, ctx }, same, reset: () => feed(GS.reset(ctx), 3e6) };
}

test('GS reset gives the starting values; the version reply is the probe\'s', opts, () => {
  const { m, reset, same, ask } = unit(); assert.ok(m.arranger); reset(); assert.ok(!m.arranger);
  for (const k of KEYS) same(k, obj(k).init(), 'after a GS reset');
  const r = ask(def.probe.bytes(ctx)); assert.ok(r.length === 1 && def.probe.match(r[0]));
  assert.deepEqual(ask([0xf0, 0x7e, 0x10, 6, 1, 0xf7]), [], 'no identity reply');
});

for (const mode of ['GS', 'normal']) test(`every setting lands where the editor keeps it, ${mode} mode`, opts, () => {
  const { m, feed, reset, same } = unit(); if (mode === 'GS') reset(); let n = 0;
  const state = Object.fromEntries(KEYS.map((k) => [k, AREAS[k](m)]));
  for (const key of KEYS) for (const p of obj(key).params) {
    if (p.readOnly || (key === 'gsParts' && ![0, 1, 10].includes(p.block)) || (key === 'gsDrums' && (p.note * 5 + p.k) % 11)) continue;
    const o = obj(key), all = (p.dynamic && p.options ? p.dynamic(AREAS[key](m), ctx) : p).options?.map(([v]) => v) ?? [p.min, (p.min + p.max) >> 1, p.max];
    for (const v of all.length <= 8 ? all : [all[0], all[all.length >> 1], all.at(-1)]) {
      if (p.group === 'Voice reserve' && p.key !== 'sys20') feed(dt1([0x42], 0x10, [0x40, 1, 0x10], Array(16).fill(0)));
      const d = AREAS[key](m), raws = list(o.sendParam(p, v, d, ctx));
      writeParam(d, p, v); p.after?.(d, v, ctx);
      for (const raw of raws) feed(raw, /Tone|Drum part/.test(p.label) ? 1e6 : 2e5);
      same(key, d, `${p.key} ${p.label} = ${v} (${raws.map(hex)})`); state[key] = d;
      if (key === 'gsParts' && /Tone|Drum part/.test(p.label)) state.gsDrums = AREAS.gsDrums(m);
      for (const k of KEYS) if (k !== key) same(k, state[k], `after ${key} ${p.key} = ${v}`);
      n++;
    }
  }
  for (const p of [...GS.SYSTEM, ...GS.PARTS.filter((x) => x.block === 1)]) { // out of range is held at the end of the range
    if (p.readOnly || !p.wire || p.wire.len !== 1 || p.key === 'b1_15') continue;
    for (const v of [0, 127]) {
      feed(dt1([0x42], 0x10, p.wire.addr, [v]), 3e5);
      const got = readParam(AREAS[GS.SYSTEM.includes(p) ? 'gsSystem' : 'gsParts'](m), p), lo = p.options ? p.options[0][0] : p.min, hi = p.options ? p.options.at(-1)[0] : p.max;
      assert.equal(got, Math.max(lo, Math.min(hi, v)), `${p.key} ${p.label}: ${v} sent`);
    }
  }
  assert.ok(n > 1000, String(n));
});

test('whole sends, reads and files', opts, async () => {
  const { m, feed, reset, same, ask, api } = unit(); reset();
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const key of ['gsParts', 'gsDrums', 'gsSystem']) { // parts first: they load the kits
    const o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && (p.group !== 'Voice reserve' || p.key === 'sys20') && !['Drum part', 'Tone'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    if (key === 'gsParts') { d[112] = 0; d[113] = 48; }
    for (const raw of list(o.sendAll.build(d, ctx))) feed(raw, 3e5);
    m.run(3e6); same(key, d, 'sent whole');
    assert.equal(hex(await o.fetch(api)), hex(d), `${key} read back`);
  }
  for (const step of def.fullDump) if (!step.silentOk) assert.equal(ask(step.bytes(ctx)).filter((r) => step.accept(r)).length, step.expect, step.label);
});

test('the kits load the values the editor has', opts, () => {
  const { m, feed, reset } = unit(); reset();
  for (const k of SC.kits) { feed(dt1([0x42], 0x10, [0x40, 0x10, 0], [0, k.pc]), 1.5e6); assert.equal(hex(AREAS.gsDrums(m).subarray(0, 908)), hex(GS.kitValues(k.pc)), k.name); }
});

test('the demo unit keeps and answers what the unit does', opts, () => {
  const { feed, reset, same, ask } = unit(); reset();
  const sim = def.simulate(), w = (a, d) => dt1([0x42], 0x10, a, d); sim.handle(u8(GS.reset(ctx)));
  const both = (raw) => { sim.handle(u8(raw)); feed(raw, 1.2e6); for (const k of KEYS) same(k, sim.state.gs[SIM[k]], hex(raw)); };
  const read = (addr, size) => { const raw = rq1([0x42], 0x10, addr, size); assert.deepEqual((sim.handle(u8(raw)) ?? []).map(hex), ask(raw).map(hex), hex(raw)); };
  const kitPcs = [0, 8, 25, 26, 48, 49, 60, 64, 127, 5]; let s = 5; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (let i = 0; i < 150; i++) { const b = rnd(4); both(rnd(3) ? w([0x40, 0x10 | b, 0], [rnd(4) ? 0 : 8, kitPcs[rnd(10)]]) : w([0x40, 0x10 | b, 0x15], [rnd(3)])); }
  const seq = (n, f) => Array.from({ length: n }, (_, i) => (f + i * 3) & 127);
  // several settings in one message, sizes that do not fit (not from the channel on: the unit then takes no more SysEx)
  for (const [a, d] of [[[0x40, 1, 0x33], seq(12, 17)], [[0x40, 1, 0x36], [9, 3, 3, 3]], [[0x40, 1, 0], chars('Sixteen letters!')], [[0x40, 1, 0], seq(18, 40)], [[0x40, 1, 0x10], [...Array(12).fill(2), 0, 0, 0, 0]], [[0x40, 1, 0x10], Array(16).fill(2)],
    [[0x40, 0, 0], [0, 4, 4, 1]], [[0x40, 0, 0], [0, 0, 0, 1]], [[0x40, 0x11, 0x17], [7, 3]], [[0x40, 0x11, 0x1e], seq(12, 100)], [[0x40, 0x11, 0x36], seq(6, 33)], [[0x40, 0x11, 0x40], seq(12, 40)], [[0x40, 0x21, 8], seq(12, 49)],
    [[0x40, 0x11, 0], [8, 4, 3, 0]], [[0x41, 1, 126], seq(5, 17)], [[0x41, 0x18, 126], [1, 0]], [[0x41, 0, 0], chars('Kit name abc')], [[0x40, 0x11, 0x23], [0]], [[0x48, 1, 0x10], [0, 8, 0, 4]], [[0x49, 1, 0x7c], [1, 2, 3, 4]], [[0x4a, 0, 0], [1]]]) both(w(a, d));
  for (const p of [...GS.SYSTEM, ...GS.PARTS.filter((x) => x.block === 1), ...GS.DRUMS.filter((x) => x.note === 40)]) if (p.wire) read(p.wire.addr, p.wire.len);
  read([0x40, 1, 0x33], 3); read([0x48, 0, 0], 144); read([0x49, 0x12, 0], 256); read([0x49, 0x1e, 0], 24);
});

test('arranger settings: read, write, what they do; GS mode refuses them and Leave GS mode ends it', opts, async () => {
  const { m, feed, ask, reset, api } = unit(), o = obj('arranger');
  assert.equal(hex(await o.fetch(api)), '000000');
  for (const p of o.params) for (const [v] of p.options) { feed(o.sendParam(p, v, null, ctx), 6e5); assert.equal((await o.fetch(api))[p.offset], v, `${p.key} ${v}`); }
  // with 7F the lowest key below the chord is the bass note (D730), else its root is
  for (const [v, chord, bass] of [[0, [43, 48, 52, 55], 0], [0x7f, [43, 48, 52, 55], 7], [0, [47, 48, 52, 55], 0], [0x7f, [47, 48, 52, 55], 11]]) {
    const x = unit(); x.feed(T.settingMessage(T.SETTINGS[1], 1, ctx), 5e5); x.feed(T.settingMessage(T.SETTINGS[2], v, ctx), 5e5);
    x.feed([0x90, ...chord.flatMap((n) => [n, 90])], 8e5); assert.equal(x.m.ram[0xd730], bass, `${chord} ${v}`);
  }
  reset(); assert.deepEqual(ask(rq1([0x77], 0x10, [0x25, 0, 1], 1)), []); await assert.rejects(o.fetch(api), /normal mode only/);
  feed(T.EXIT_GS(ctx), 3e6); assert.ok(m.arranger); assert.equal(hex(await o.fetch(api)), '000000');
});

test('the song goes out and comes back byte for byte', opts, async () => {
  const a = unit(), b = unit(), o = obj('song');
  assert.equal(hex(await o.fetch(a.api)), hex(emptySong()), 'a memory without a song');
  const d = emptySong(); for (let i = 652; i < d.length; i++) d[i] = (i * 7 + (i >> 8) * 13) & 255; d[0] = 0; d[639] = 5;
  for (const raw of o.sendAll.build(d, ctx)) b.feed(raw, 2e5);
  b.m.run(4e6);
  assert.equal(hex(b.m.song.subarray(0, 0x8000)), hex(d.subarray(652))); assert.equal(hex(await o.fetch(b.api)), hex(d));
});

test('whole messages with a wrong header: no answer, nothing changed', opts, () => {
  const { m, feed, same, reset } = unit(), o = obj('gsParts'), p = o.params.find((x) => x.block === 1 && x.wire?.len === 1 && !x.options && x.min === 0 && x.max === 127), read = () => AREAS.gsParts(m), was = read(), next = readParam(was, p) === 33 ? 34 : 33;
  const write = list(o.sendParam(p, next, was, ctx))[0], get = rq1([0x42], 0x10, p.wire.addr, 1); assert.equal(hex(write), hex(dt1([0x42], 0x10, p.wire.addr, [next])));
  for (const [what, x] of wrongHeaders(get, [0x42])) { m.out = []; feed(x, 3e5); assert.deepEqual(packets(m.out), [], `a request with ${what}`); }
  for (const [what, x] of wrongHeaders(write, [0x42])) { feed(x, 1.2e6); same('gsParts', was, `after a write with ${what}`); }
  feed(write, 1.2e6); assert.equal(readParam(read(), p), next);
});
