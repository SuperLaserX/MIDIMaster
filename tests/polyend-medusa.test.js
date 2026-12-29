// Polyend / Dreadbox Medusa: the sound and the sequence as the page shows them, the reports that may go out, the USB session with a
// pretend unit on a pretend WebHID, files, wavetables, the translator. The unit's own program: polyend-medusa-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { canScan } from '../js/devices/generic/objects.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/polyend-medusa-protocol.js';
import * as S from '../js/devices/defs/polyend-medusa-sound.js';
import { MedusaLink, linkOf, kept } from '../js/devices/defs/polyend-medusa-link.js';
import { fakeHid } from '../js/devices/defs/polyend-medusa-sim.js';
import { replace, readLibraryFile } from '../js/devices/defs/polyend-medusa-library.js';
import def, { allControllers, receive, tableBytes, bytesTable } from '../js/devices/defs/polyend-medusa.js';

const [sound, sequence] = def.objects, same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const now = (d, p) => ({ ...p, ...(p.dynamic?.(d, { data: {} }) ?? {}) }), par = (k) => S.PARAMS.find((p) => p.key === k), seq = (k) => S.SEQUENCE_PARAMS.find((p) => p.key === k);
class Editor extends Emitter {
  constructor(hid) { super(); this.kept = []; Object.assign(this, { hidForTest: { hid, clicked: () => true, ask: async () => { this.asked = (this.asked ?? 0) + 1; return this.yes !== false; }, timeout: 60 }, entry: { id: 'polyend-medusa', model: 'Medusa' }, def, objectData: {}, host: { library: { put: async (e) => { this.kept.push(e); } } } }); }
  error(err) { this.failed = err; }
}
const start = async () => { const hid = fakeHid({ allowed: true }), g = new Editor(hid), L = linkOf(g); await L.connect(); return { hid, g, L, unit: hid.unit }; };

test('every value of a sound shows a text, can be typed, and written back changes no byte', () => {
  for (const mode of [0, 3]) {
    const d = S.initSound(); par('mode').set(d, mode);
    for (const p of S.PARAMS) {
      const q = now(d, p), v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, { data: {} });
      assert.ok(same(d, y), p.key); const t = formatParam(q, v); assert.ok(t !== '' && !/undefined|NaN/.test(t), `${p.key}: ${t}`);
      if (q.options) assert.ok(q.options.some((o) => o[0] === v), p.key); else assert.equal(formatParam(q, parseParam(q, t)), t, `${p.key}: ${t}`);
    }
  }
  assert.equal(new Set(S.PARAMS.map((p) => p.key)).size, S.PARAMS.length); assert.equal(par('d1tune').dynamic(S.initSound()).max, 12);
  assert.ok(!S.FIELD.has('envftarget') && !S.FIELD.has('envaon'), 'fixed by the program: not offered');
});

test('live changes: a controller each, and what the unit sends shows on the page', () => {
  const d = S.initSound(); par('cutoff').set(d, 0); par('resonance').set(d, 4095);
  assert.deepEqual(sound.sendParam(par('cutoff'), 0, d, { channel: 4 }), [0xb4, 40, 0]); assert.deepEqual(sound.sendParam(par('resonance'), 4095, d, {}), [0xb0, 41, 127]);
  assert.equal(sound.sendParam(par('scale'), 3, d, {}), null); assert.match(par('scale').help, /Store/);
  const got = receive([0xb0, 41, 127], S.initSound()); assert.equal(par('resonance').get(got), 4095); assert.equal(receive([0xb0, 2, 5], d), null);
  const n = allControllers(d, {}).length; par('pos2').set(d, 4000); assert.equal(allControllers(d, {}).length, n - 1, 'different positions have no message');
  assert.deepEqual(sound.slots.recall(1, 63, { channel: 1 }), [[0xc1, 127]]);
});

test('steps: notes, types, and settings that a step changes', () => {
  const d = S.initSequence(), n = S.sequenceBytes(d).length; assert.equal(n, X.SEQUENCE_BYTES);
  assert.equal(S.parseNote('C3'), 36); assert.equal(S.noteName(36), 'C3'); assert.equal(S.parseNote(''), -1); assert.equal(S.parseNote('H2'), null);
  const cutoff = S.FIELD.get('cutoff'), wave = S.FIELD.get('d1wave'); S.setLock(d, 5, cutoff, 1000); S.setLock(d, 5, wave, 4);
  assert.equal(S.lockValue(d, 5, cutoff), 1000); assert.equal(S.lockValue(d, 5, wave), 4); assert.equal(S.lockValue(d, 6, cutoff), null); assert.equal(d[0x20 + 5 * 0x118] & 0x80, 0x80);
  S.setLock(d, 5, cutoff, null); assert.equal(d[0x20 + 5 * 0x118] & 0x80, 0x80); S.setLock(d, 5, wave, null); assert.equal(d[0x20 + 5 * 0x118], 1);
  S.setLock(d, 9, wave, 2); const e = S.withLanes(d), at = S.LOCKABLE.indexOf(wave), l = [...Array(S.LANES).keys()].find((i) => seq(`lane${i}`).get(e) === at);
  assert.ok(l >= 0, 'the lanes show what the steps change'); assert.equal(seq(`s9l${l}`).get(e), 2); seq(`s9l${l}`).set(e, -1); assert.equal(S.lockValue(e, 9, wave), null);
  const m = S.SEQUENCE_GRID.pattern({ data: e, params: S.SEQUENCE_PARAMS }); assert.equal(m.lanes.length, 7 + S.LANES); assert.ok(m.lanes.every((x) => x.steps.length === 64 && x.steps.every(Boolean)));
  assert.equal(m.lanes[7 + l].parse('triangle'), 2); assert.equal(m.lanes[7 + l].parse(''), -1); assert.equal(m.lanes[7 + l].show(3, 0), 'Sine');
  assert.ok(sequence.notLive && sequence.mainlib === false);
});

test('only reads and stores of the right size can go out', async () => {
  const { L } = await start(), ok = (r) => L.port.allowed(r);
  for (const [a, d] of [[0, X.SOUND_BYTES], [3, X.SEQUENCE_BYTES], [4, X.WAVETABLE_BYTES]]) assert.ok(X.storeReports(a, 63, new Uint8Array(d).fill(255)).every(ok));
  assert.ok(ok(X.readRequest(4, 63)) && ok(X.pcMode(true)) && ok(X.pcMode(false)));
  for (const r of [[6, 0, 0, 0, 1, 0, 1, 0, 1, 0], [0x24, 0, 0, 0, 30], [0x25, 0], [0x26, 0], [3, 0, 5, 0, 0, 0], [3, 0, 0, 0, 64, 0], [4, 0, 0xf1, 0, 0, 0, 0, 0], [4, 0, 0x20, 0x46, 0, 0, 0, 0], [4, 0, 0xf0, 0, 2, 0, 0, 0], [0x22, 0], [0x7f, 1], [0, 0]]) assert.equal(ok(r), null, r.join());
  assert.throws(() => X.storeReports(0, 64, new Uint8Array(240))); assert.throws(() => X.storeReports(2, 0, new Uint8Array(240)));
});

test('the session: asks once, works in the PC mode, keeps what it replaces, reads back', async () => {
  const no = new Editor(fakeHid({ allowed: true })); no.yes = false; await assert.rejects(linkOf(no).connect(), { code: 'none' }); assert.equal(linkOf(no).state, 'closed');
  const { g, L, unit } = await start(); assert.equal(g.asked, 1); assert.ok(!L.open === false);
  const d = S.soundBytes(S.initSound()); par('cutoff').set(d, 777);
  assert.deepEqual(await replace(g, L, [{ area: 1, place: 9, data: d }]), []); assert.ok(same(unit.get(1, 9), d)); assert.equal(unit.pc, false, 'the pads are back');
  assert.equal(g.kept.length, 1); const old = X.readFile(g.kept[0].bytes); assert.equal(old.length, 1); assert.deepEqual([old[0].area, old[0].place], [1, 9]); assert.ok(!same(old[0].data, d));
  const before = unit.log.length; assert.deepEqual(await replace(g, L, [{ area: 1, place: 9, data: d }]), []); assert.equal(unit.log.length - before, 3, 'the same again: read only'); assert.equal(g.kept.length, 1);
});

test('slots: Store goes over USB, a lost or silent unit says so', async () => {
  const { g, hid, L, unit } = await start(); def.status(g); const ctx = { data: g.objectData }, d = S.initSound(); par('a1wave').set(d, 3);
  for (const o of def.objects) assert.equal(canScan(o, 0, ctx), false, 'no names: reading them would only replace what plays');
  assert.match(sound.slots.storeQuestion(0, 3, ctx, d), /A4.*Branch Library/); assert.deepEqual(sound.slots.store(0, 3, ctx, d), []); assert.equal(await sound.slots.stored({ g }, 0, 3, d), true);
  assert.equal(par('a1wave').get(await sound.slots.fetch({ g }, 0, 3)), 3); const q = await sequence.slots.fetch({ g }, 1, 0); assert.equal(q.length, S.SEQUENCE_SIZE);
  hid.device.deaf = true; await assert.rejects(L.work(({ read }) => read(0, 0)), { code: 'timeout' }); hid.device.deaf = false;
  await L.work(({ read }) => read(0, 0)); hid.pull(); assert.equal(L.state, 'lost'); await assert.rejects(L.work(() => 1), { code: 'lost' }); assert.ok(unit);
  const bare = new MedusaLink(null, { hid: null }); assert.equal(bare.state, 'unsupported'); await assert.rejects(bare.connect(), { code: 'unsupported' });
});

test('a sound of an older OS in P1 or P2 loses its tuning once, one stored from here keeps it', () => {
  const d = S.initSound(); par('mode').set(d, 1); par('a2tune').set(d, 7); d[0xdd] = 0;
  assert.equal(par('a2tune').get(kept(0, d)), 0); assert.equal(par('a2tune').get(kept(0, S.soundBytes(d))), 7);
});

test('.polyend files and wavetables, there and back', () => {
  const places = [{ area: 0, place: 0, data: S.initSound() }, { area: 2, place: 0, data: S.sequenceBytes(S.initSequence()) }, { area: 4, place: 5, data: Uint8Array.from({ length: X.WAVETABLE_BYTES }, (_, i) => (i * 37) & 255) }];
  const f = X.writeFile(places); assert.deepEqual(X.readFile(f), places); assert.equal(X.readFile(new Uint8Array(64)), null); assert.equal(X.readFile(f.slice(1)), null);
  const bad = Uint8Array.from(f); bad[64 * 2 + 9] ^= 1; assert.throws(() => X.readFile(bad), /checksum/); assert.throws(() => X.readFile(f.slice(0, 64 * 4)), /cut short/);
  assert.equal(readLibraryFile('x.polyend', f).length, 1); assert.equal(readLibraryFile('x.bin', new Uint8Array(100)), null);
  assert.ok(same(tableBytes(bytesTable(places[2].data)), places[2].data)); assert.equal(def.wavetables.files[0].read(f.buffer)[0].name, 'Wavetable 6');
});

test('translator: its own sounds whole, others by their parts', () => {
  const d = S.initSound(); par('d1wave').set(d, 3); par('envfon').set(d, 1); par('envfamount').set(d, 2000);
  const c = sound.toCommon(d); assert.ok(same(sound.fromCommon(c, S.initSound()).data, d));
  delete c.extra; const { data, report } = sound.fromCommon({ ...c, voice: { mode: 'poly' } }, S.initSound()); assert.ok(report.mapped.length > 5);
  assert.equal(par('mode').get(data), 1); assert.equal(par('d2wave').get(data), 3, 'all three voices alike'); assert.ok(Math.abs(par('envfamount').get(data) - 2000) < 2);
});
