// Roland G-800 and G-1000: the documented addresses, the tone and drum set lists, one read of everything, sending and reading back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SC as G8 } from '../js/devices/defs/roland-g800.js';
import { SC as G1 } from '../js/devices/defs/roland-g1000.js';
import { SC as S88 } from '../js/devices/defs/roland-sc88.js';
import { parseDt1, rq1 } from '../js/core/midi/roland.js';

const ctx = { deviceId: 0x10, data: {}, loaded: new Set() };
const client = (unit, log = []) => ({ request: async (bytes, { collect }) => { log.push(Array.from(bytes)); for (const r of unit.handle(Uint8Array.from(bytes)) ?? []) collect({ raw: Uint8Array.from(r) }); } });
const obj = (sc, key) => sc.def.objects.find((o) => o.key === key);
const flat = (x) => (typeof x[0] === 'number' || x instanceof Uint8Array ? [x] : [...x].flatMap(flat));
const count = (sc, map) => { let n = 0; for (let pc = 0; pc < 128; pc++) for (let b = 0; b < 128; b++) if (sc.toneName(map, b, pc)) n++; return n; };

test('tones and drum sets', () => {
  assert.deepEqual([1, 2].map((m) => count(G8, m)), [418, 453]);
  assert.deepEqual([1, 2, 3].map((m) => count(G1, m)), [418, 654, 966]);
  assert.equal(G8.toneName(2, 28, 105), 'Oud&Strings'); assert.equal(G8.toneName(2, 17, 21), 'DetunedAcc2'); assert.equal(G1.toneName(2, 16, 23), 'DetunedAcc2');
  assert.equal(G1.toneName(2, 17, 40), 'FolkViolnVb'); assert.equal(G8.toneName(2, 17, 40), null); assert.equal(G1.toneName(2, 126, 0), 'Piano 2');
  assert.deepEqual(G8.KITS.map((k) => k.map((x) => x.pc + 1)), [[1, 9, 17, 25, 26, 33, 41, 49, 57], [1, 2, 9, 17, 25, 26, 27, 33, 41, 49, 50, 51, 52, 57, 58]]);
  assert.equal(G1.KITS[2].length, 25);
  const set = G8.kitOf(2, 51), key = new Map(set.notes);
  assert.deepEqual([28, 36, 46, 52, 60, 69, 77, 78, 79, 87].map((n) => key.get(n)), ['ZaghrutaLoop', 'TR-707 BD', 'TR-707 HH Open', 'Doholla Dom', 'Doff Tak 3', 'Tabla Rim 1', 'Rek Slap', undefined, 'Rek Khan-c', 'Jingle Bell']);
});

test('only what the manual has', () => {
  for (const sc of [G8, G1]) {
    assert.deepEqual(sc.def.objects.map((o) => o.key), ['gsParts', 'gsDrums', 'gsSystem']);
    assert.equal(sc.def.fromDocs, true);
    for (const o of sc.def.objects) for (const p of o.params) if (p.ad) {
      const [hh, mid, a] = p.ad;
      assert.ok(!(hh === 0 && mid === 0), p.key); assert.ok(!(hh === 0x50 && mid < 4), p.key); assert.ok(!(hh === 0x40 && mid === 1 && a === 0x36), p.key);
      if ((hh & 0xef) === 0x40 && mid >> 4 === 4) assert.ok([0, 1, 0x20].includes(a), p.key);
      if ((hh & 0xef) === 0x40 && mid >> 4 === 1) assert.ok(![0x25, 0x26, 0x38].includes(a), p.key);
    } else assert.ok(p.hidden && p.readOnly, `${p.key} without an address`);
    assert.deepEqual(obj(sc, 'gsParts').actions.map((a) => a.label), ['GS reset', 'Arranger mode']);
    assert.ok(!sc.def.objects.some((o) => o.params.some((p) => /double module|No page of the unit/.test(p.help ?? ''))));
  }
  assert.ok(obj(S88, 'gsUserTone') && obj(S88, 'gsUserKits'), 'the SC-88 keeps its user memories');
  assert.deepEqual(obj(G8, 'gsSystem').params.find((p) => p.key === 'A_eqHighF').options, [[0, '4 kHz'], [1, '8 kHz']]);
});

test('one request reads everything', async () => {
  const unit = G8.def.simulate(), log = [], api = { ctx, g: { client: client(unit, log), loadedKeys: new Set() }, send: (m) => flat(m).forEach((x) => unit.handle(Uint8Array.from(x))) };
  const parts = obj(G8, 'gsParts'), system = obj(G8, 'gsSystem'), drums = obj(G8, 'gsDrums');
  const set = (o, d, find, v) => { const p = o.params.find(find); api.send(o.sendParam(p, v, d, ctx)); };
  set(parts, parts.init(), (p) => p.label === 'Level' && p.section === 'b2', 77);
  set(system, system.init(), (p) => p.key === 'A_revTime', 99);
  set(drums, drums.init(), (p) => p.key === 'm3_1_40', 55);
  const d = await parts.fetch(api), s = await system.fetch(api), r = await drums.fetch(api);
  assert.equal(log.length, 1, 'the three pages share one answer');
  assert.deepEqual(log[0], Array.from(rq1([0x42], 0x10, [0x0c, 0, 0], 0)));
  assert.equal(d[parts.params.find((p) => p.label === 'Level' && p.section === 'b2').offset], 77);
  assert.equal(s[system.params.find((p) => p.key === 'A_revTime').offset], 99);
  assert.equal(r[drums.params.find((p) => p.key === 'm3_1_40').offset], 55);
  const silent = { ctx, g: { client: { request: async () => {} } } }, other = G1.def.objects[0];
  await assert.rejects(other.fetch(silent), /missing/);
});

test('whole objects go out and come back', () => {
  for (const sc of [G8, G1]) for (const o of sc.def.objects) {
    const d = o.init(), list = o.params.filter((p) => p.ad && !p.hidden && !p.readOnly && !p.after && !p.bits && !p.options && !p.size && p.max > 90), p = list[5];
    d[p.offset] = 90;
    const bytes = o.toSyx(d, ctx), msgs = [];
    for (let i = 0, at = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { msgs.push(Uint8Array.from(bytes.slice(at, i + 1))); at = i + 1; }
    for (const m of msgs) assert.ok(parseDt1(m, [0x42], 3)?.ok);
    assert.deepEqual(o.fromSyx(msgs), d, `${sc.def.deviceIds[0]} ${o.key}`);
    const c = o.toCommon(d), back = o.fromCommon(c, o.init()); assert.ok(c, o.key); assert.equal((back.data ?? back).length, d.length, o.key);
  }
});

test('a drum set with unknown values leaves the map alone', async () => {
  const unit = G8.def.simulate(), was = unit.state.gs.ram.slice();
  const o = obj(G8, 'gsParts'), d = o.init(), tone = o.params.find((p) => p.label === 'Tone' && p.section === 'a0');
  assert.ok(tone.dynamic(d, ctx).options.some(([v, l]) => v === 51 && /ARABIC/.test(l)));
  for (const m of flat(o.sendParam(tone, 51, d, ctx))) unit.handle(Uint8Array.from(m));
  const now = unit.state.gs.ram, at = G8.gather(now, 'gsDrums'), before = G8.gather(was, 'gsDrums');
  assert.deepEqual(at, before);
  assert.equal(G8.gather(now, 'gsParts')[tone.offset + 1], 51);
});
