// Boss GS-10: the tables of its MIDI document, one setting in a message, reading area by area, storing, quick settings, system
// settings, complete dump and files, translator. The demo unit takes only what the document allows.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T, T as TR } from '../js/devices/defs/boss-gs10.js';
import { P, QK, SY, patchLabel } from '../js/devices/defs/boss-gs10-params.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, quick, phrase, system } = T, U8 = (m) => Uint8Array.from(m), hex = (m) => Buffer.from(m).toString('hex'), range = (n) => Array.from({ length: n }, (_, i) => i), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const K = (k) => P.byKey.get(k), get = (d, k) => readParam(d, K(k)), text = (d, k) => { const p = { ...K(k), ...(K(k).dynamic?.(d, {}) ?? {}) }; return formatParam(p, readParam(d, p)); };
function rig() {
  const sim = def.simulate(), told = [], ctx = { deviceId: 0, channel: 0, names: {}, data: {} }, log = [];
  const client = { send: async (m) => { log.push(m); sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); assert.ok(complete(), `whole answer to ${hex(m)}`); } };
  return { sim, told, log, put: (ms) => { for (const m of ms) sim.handle(U8(m)); }, api: { ctx, g: { client }, toast: (t) => told.push(t), confirm: async () => true, data: null } };
}

test('the tables: size, every byte, the numbers of the assign targets', () => {
  assert.equal(P.SIZE, 399); assert.equal(P.TARGETS.length, 256); assert.equal(QK.QUICK.length, 10); assert.deepEqual(QK.QUICK.map((q) => q.size), [9, 2, 6, 15, 9, 18, 7, 7, 7, 10]);
  const seen = new Set([...range(16).map((i) => P.NAME + i), ...P.PARAMS.flatMap((p) => range(p.size ?? 1).map((i) => p.offset + i))]); assert.equal(seen.size, 399);
  for (const [n, t] of [[0x10, 'TM: Level'], [0x35, 'FB: Vib Depth'], [0x39, 'OD: On/Off'], [0x41, 'PRE: Channel Select'], [0x50, 'PRE: Direct Level'], [0x5c, 'FX2: FX Select'], [0x76, 'HR: Direct Level'], [0x86, 'OC: Direct Level'], [0xa5, 'SDD: DlyTime'], [0xb3, 'AR: Phrase'], [0xcc, 'SYN: Direct Level'], [0xd7, 'SEQ: Level'], [0xe8, 'RV: On/Off'], [0xf3, 'FV: Level'], [0xf5, 'MST: Master BPM'], [0xf6, 'TUNER On/Off'], [0xff, 'CH Select Dec']]) assert.equal(P.TARGETS[n][0].replace('FX Select', 'FX Select'), t);
  const sys = new Set([...SY.KEEP, ...SY.SYSTEM_PARAMS.flatMap((p) => range(p.size ?? 1).map((i) => p.offset + i))]); assert.equal(sys.size, SY.SYSTEM_SIZE); assert.deepEqual([patchLabel(0), patchLabel(99), patchLabel(100), patchLabel(199)], ['U001', 'U100', 'P101', 'P200']);
});
test('texts at the ends of the tables', () => {
  const d = P.blank(), at = (k, v) => { writeParam(d, K(k), v); return text(d, k); };
  assert.deepEqual([at('dd_dlytime', 0x59), at('dd_dlytime', 0x5a), at('dd_dlytime', 0x66)], ['1780ms', 'BPM 1/16', 'BPM 1/1']); assert.equal(K('dd_dlytime').max, 0x66); assert.equal(K('dd_dlytime').parse('1800 ms'), 0x59); assert.equal(K('dd_dlytime').parse('1/16'), 0x5a);
  assert.equal(K('hr_hr1_predly').max, 2 * 128 + 0x33); assert.equal(K('sdd_dlytime').max, 3 * 128 + 0x17); assert.equal(K('mst_master_bpm').max, 128 + 0x52); assert.equal(at('mst_master_bpm', 210), '250');
  assert.deepEqual([K('ph_step_rate').max, at('ph_step_rate', 0), at('ph_step_rate', 1), at('ph_step_rate', 0x66)], [0x72, 'Off', '0', 'BPM 1/1']); assert.equal(K('eq_lo_mid_f').options.length, 0x1c); assert.equal(K('enh_freq').options[0x0b][1], '10.0kHz'); assert.equal(K('enh_freq').options[0][1], '800Hz');
  assert.equal(K('pre_a_type').options.length, 0x30); assert.equal(K('od_type').options.length, 0x19); assert.equal(K('as1_source').options.length, 0x42); assert.equal(K('fl_low_cut').options.length, 11); assert.equal(K('lm_ratio').options.length, 0x12); assert.equal(K('hr_hr1_harm').options.length, 0x3a);
});
test('every setting goes to the unit in messages of one setting', async () => {
  const { sim, api } = rig(); sim.state.temp = P.blank();
  for (const p of P.PARAMS) {
    const d = Uint8Array.from(sim.state.temp); const q = { ...p, ...(p.dynamic?.(d, api.ctx) ?? {}) }, { min, max } = paramRange(q);
    for (const v of [max, min]) { writeParam(d, p, v); for (const m of list(p.send(v, api.ctx, d))) sim.handle(U8(m)); assert.deepEqual(sim.state.temp, d, p.key); }
  }
  assert.equal(sim.state.refused, 0);
  assert.equal(hex(list(K('pre_b_gain').send(0, api.ctx, P.blank()))[0]).slice(0, 22), 'f0410000631209000312' + '32');
  const d = patch.nameField.set(Uint8Array.from(sim.state.temp), 'NEW NAME'); for (const m of list(patch.nameField.send(d, api.ctx))) sim.handle(U8(m)); assert.equal(patch.name(sim.state.temp), 'NEW NAME'); assert.equal(sim.state.refused, 0);
});
test('reading, playing, storing', async () => {
  const { sim, api, log } = rig(); assert.deepEqual(await patch.fetch(api), P.fit(sim.state.temp));
  const d = await patch.slots.fetch(api, 1, 4); assert.equal(patch.name(d), 'PRESET 105'); assert.equal(sim.state.patch, 104); assert.equal(await patch.slots.fetchName(api, 0, 2), 'BIG LEAD');
  assert.equal(hex(log.at(-1)), 'f041000063120a00000000680ef7'); // Patch Change to P105
  T.playMessages; patch.setName(d, 'STORED'); writeParam(d, K('as3_target'), 0xa5); const w = patch.slots.store(0, 41, api.ctx, d); for (const m of w) sim.handle(U8(m));
  assert.equal(sim.state.refused, 0); assert.deepEqual(sim.state.user[41], P.fit(d)); assert.equal(await patch.slots.stored(api, 0, 41, d), true); assert.equal(await patch.slots.stored(api, 0, 42, d), false); assert.match(def.describe(U8(w.at(-1))), /Write .*U042/);
});
test('files and complete dumps go back setting by setting', async () => {
  const { sim, api, put } = rig(), other = def.simulate(), d = T.demoPatch(5); patch.setName(d, 'FROM FILE');
  const file = []; let m = []; for (const b of patch.toSyx(d, api.ctx)) { m.push(b); if (b === 0xf7) { file.push(m); m = []; } } assert.deepEqual(patch.fromSyx(file), P.fit(d)); assert.ok(file.every((x) => def.recognise(U8(x))));
  put(T.tidySend(file, api.ctx)); assert.deepEqual(sim.state.temp, P.fit(d)); assert.equal(sim.state.refused, 0);
  other.state.user[7] = Uint8Array.from(d); other.state.phrases[3].fill(30); writeParam(other.state.system, SY.SYSTEM_PARAMS.find((p) => p.key === 'map1_127'), 199); other.state.system[SY.KEEP[0]] = 9;
  const steps = def.fullDump.filter((s) => !s.optional && !/U0(0[1-79]|[1-9]\d)|U100/.test(s.label)), dump = []; for (const s of steps) { const got = other.handle(U8(s.bytes(api.ctx))); assert.ok(got.length && got.every((r) => s.accept(r)) && s.expect(got), s.label); dump.push(...got); }
  assert.equal(new Set(def.fullDump.map((s) => s.label)).size, def.fullDump.length);
  const kept = sim.state.system[SY.KEEP[0]], back = T.tidySend(dump, api.ctx); put(back); assert.equal(sim.state.refused, 0); assert.deepEqual(sim.state.user[7], P.fit(d)); assert.deepEqual(sim.state.phrases, other.state.phrases);
  assert.equal(sim.state.system[SY.KEEP[0]], kept, 'the Device ID stays'); const want = Uint8Array.from(other.state.system); for (const o of SY.KEEP) want[o] = sim.state.system[o]; assert.deepEqual(sim.state.system, want);
  assert.deepEqual(T.tidySend(back, api.ctx).map(hex), back.map(hex), 'once more changes nothing'); assert.deepEqual([...new Set(def.libraryItems(dump).map((x) => x.object))].sort(), ['patch', 'phrase', 'system']);
});
test('quick settings: counted, read, put into the patch', async () => {
  const { sim, api } = rig(), x = await quick.slots.fetch(api, 10 + 5, 39); assert.equal(quick.name(x), 'QUICK 40'); assert.equal(quick.slots.count(15), 40); await assert.rejects(quick.slots.fetch(api, 10 + 1, 6), /6 presets/); assert.equal(quick.slots.writable(12), false);
  const d = api.ctx.data.patch = Uint8Array.from(sim.state.temp), y = QK.initQuick(3); y[1] = 34; y[1 + 1] = 99; y[y.length - 1] = 2; api.data = y; await quick.actions[0].run(api);
  assert.equal(get(d, 'pre_c_type'), 34); assert.equal(get(d, 'pre_c_gain'), 99); assert.deepEqual(sim.state.temp, d); assert.equal(sim.state.refused, 0);
  const wide = QK.initQuick(5); wide[1] = 11; QK.layQuick(wide, d); writeParam(d, K('sdd_dlytime'), 400); const t = QK.takeQuick(d, 5); assert.deepEqual(QK.encodeQuick(t).slice(0, 6), [0, 11, 0, 1, 9, 0]); assert.deepEqual(QK.decodeQuick(5, QK.encodeQuick(t)), Array.from(t.slice(1, 19)));
});
test('phrases and system settings', async () => {
  const { sim, api, log } = rig(), p = await phrase.slots.fetch(api, 0, 9); p[191] = 49; for (const m of phrase.slots.store(0, 9, api.ctx, p)) sim.handle(U8(m)); assert.equal(await phrase.slots.stored(api, 0, 9, p), true); assert.equal(hex(phrase.slots.store(0, 9, api.ctx, p).at(-1)), 'f041000063120301133f3179f7'); // User 10 B Step16
  const s = await system.fetch(api), put = (k, v) => writeParam(s, SY.SYSTEM_PARAMS.find((x) => x.key === k), v); put('extent', 120); put('wah3_presence', 9); put('map0_5', 150); s[SY.KEEP[1]] = 1; api.data = s; await system.actions[0].run(api);
  assert.equal(log.length, 3); assert.equal(sim.state.refused, 0); assert.equal(sim.state.system[SY.KEEP[1]], 0); assert.match(hex(log[0]), /^f0410000631201030002007802f7$/ ); assert.ok(log.some((m) => hex(m).startsWith('f04100006312030502040' + '9'))); await system.actions[0].run(api); assert.equal(log.length, 3);
});
test('translator', () => {
  const d = T.demoPatch(2), c = TR.toCommon(d); assert.equal(c.effects.distortion.type, 'Turbo OD'); assert.deepEqual(TR.fromCommon(c).data, P.fit(d)); delete c.extra; const { data } = TR.fromCommon(c); assert.equal(get(data, 'od_on'), 1); assert.equal(get(data, 'dd_on'), 1); assert.equal(text(data, 'od_type'), 'Turbo OD');
  const long = TR.fromCommon({ ...c, effects: { delay: { ms: 1800, level: 0.5 }, dynamics: { type: 'compressor', level: 1 } } }).data; assert.equal(get(long, 'dd_dlytime'), 89); assert.equal(get(long, 'cs_on'), 1);
});
