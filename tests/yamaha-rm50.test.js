// Yamaha RM50: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-rm50.md). Its own program: yamaha-rm50-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-rm50.js';
import * as F from '../js/devices/defs/yamaha-rm50-format.js';
import * as D from '../js/devices/defs/yamaha-rm50-data.js';
import { voiceNamed } from '../js/devices/defs/yamaha-rm50-translate.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, K, M, S, P] = def.objects, seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (o) => (!o ? [] : Array.isArray(o[0]) ? o : [o]);
const by = (o, key) => o.params.find((p) => p.key === key), view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
function open() {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, data: {}, names: {} }, handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: ctx.data, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  const api = { g, ctx, send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }) };
  const set = (o, key, v) => { writeShown(ctx.data[o.key], by(o, key), v, ctx); const out = list(o.sendParam(by(o, key), v, ctx.data[o.key], ctx)); api.send(out); return out; };
  const get = async (o, how = () => o.fetch(api)) => { ctx.data[o.key] = await how(); return ctx.data[o.key]; };
  return { sim, sent, api, ctx, set, get };
}

test('the messages: built and taken apart, damaged ones refused', () => {
  const ctx = { deviceId: 2 };
  for (const [kind, size, length] of [['voice', 72, 178], ['kit', 217, 468], ['voices', 9216, 18489], ['waves', 6912, 13881], ['presets', 3000, 6031], ['kits', 13888, 27885], ['multi', 86, 190], ['system', 690, 1398], ['programs', 256, 530]]) {
    const d = Uint8Array.from({ length: size }, (_, i) => (i * 37) & 255), m = F.dumpMsg(ctx, kind, 5, d), x = F.parseDump(m);
    assert.equal(m.length, length, kind); assert.deepEqual([x.kind, x.data], [kind, d]); assert.ok(def.recognise(m) && def.isRequest(F.askDump(ctx, kind)) && m.every((b, i) => b < 128 || !i || i === m.length - 1));
    if (kind === 'voice' || kind === 'kit') assert.equal(x.no, 5);
    m[60] ^= 1; assert.equal(F.parseDump(m), null);
  }
  assert.deepEqual(F.parseAsk(F.askDump(ctx, 'voice', 21, 3)), { kind: 'voice', bank: 21, no: 3, place: 3 });
  assert.deepEqual(F.parseChange(F.change(ctx, 3, 6, 5, 2, 1, 144)), { group: 3, bank: 6, no: 5, part: 2, setting: 1, value: 144 });
  assert.ok(!def.recognise([0xf0, 0x43, 0, 0x7a, 1, 2, 0xf7]) && !def.recognise(F.change(ctx, 1, 0, 0, 0, 0, 1)));
});

test('the lists: as many names as the unit has', () => {
  assert.deepEqual(D.PRESET_VOICES.map((x) => x.length), F.COUNTS.slice(0, 6));
  assert.deepEqual([D.PRESET_KITS.length, D.WAVES.length, D.CUTOFFS.length], [64, 134, 128]);
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const left = { voice: [6, ...seq(8, (i) => 9 + i), 17, 18, 19], kit: [...seq(10), ...seq(5, (i) => 17 + i)], multi: seq(6), system: [F.SYS.velocity + 1, F.SYS.card, ...seq(690 - F.SYS.macros, (i) => F.SYS.macros + i)], programs: [] };
  for (const o of def.objects) {
    const has = new Set(o.params.flatMap((p) => F.coversOf(p)));
    assert.deepEqual(seq(o.size).filter((i) => !has.has(i)), left[o.key], o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const sections = new Set(o.sections.map((s) => s.key)); assert.ok(o.params.every((p) => sections.has(p.section)), o.key);
  }
});

test('every setting goes into the memory chosen, and only its own bytes change', async () => {
  const o = open(), { ctx, sim } = o, held = { voice: () => sim.mem.voices[6][0], kit: () => sim.mem.kits[1][0], multi: () => sim.mem.multi, system: () => sim.mem.system, programs: () => sim.mem.programs };
  for (const obj of def.objects) {
    const d = await o.get(obj), others = JSON.stringify([Array.from(sim.mem.voices[6][1]), Array.from(sim.mem.kits[1][1])]);
    for (const end of ['max', 'min']) for (const p of obj.params) {
      const v = view(p, d, ctx);
      if (v.hidden || v.readOnly) continue;
      const options = v.options?.filter(([x]) => !/bank/.test(p.key) || x < 13), value = options ? options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end], out = o.set(obj, p.key, value);
      assert.ok(out.length, `${obj.key} ${p.key} sends`); assert.deepEqual(held[obj.key](), d, `${obj.key} ${p.key} ${end}`); assert.equal(readParam(d, p), value);
      assert.ok(String(formatParam(v, value)).length); if (v.options) assert.equal(new Set(v.options.map(([x]) => x)).size, v.options.length);
    }
    assert.equal(JSON.stringify([Array.from(sim.mem.voices[6][1]), Array.from(sim.mem.kits[1][1])]), others);
  }
});

test('a page that is not what its memory holds sends nothing until it is stored', async () => {
  const o = open(), { ctx, sim, api } = o;
  ctx.data.voice = V.init(); assert.deepEqual(o.set(V, 'level', 90), []); assert.match(V.warning(ctx), /once I-MX 1 has been read/);
  await o.get(V); assert.equal(V.warning(ctx), null); assert.equal(o.set(V, 'level', 91).length, 1); assert.equal(sim.mem.voices[6][0][0], 91);
  await o.get(V, () => V.slots.fetch(api, 2, 4)); // a preset: into the page only
  const before = Array.from(sim.mem.voices[6][0]); assert.deepEqual(o.set(V, 'level', 12), []); assert.match(V.warning(ctx), /is not what I-MX 1 holds/);
  assert.deepEqual(V.nameField.send(V.setName(Uint8Array.from(ctx.data.voice), 'X'), ctx, ctx.data.voice), null); assert.deepEqual(Array.from(sim.mem.voices[6][0]), before);
  api.send(V.slots.store(6, 40, ctx, ctx.data.voice)); assert.equal(V.warning(ctx), null); assert.ok(await V.slots.stored(api, 6, 40, ctx.data.voice));
  assert.equal(o.set(V, 'w1cutoff', 5).length, 0 + 1); assert.equal(sim.mem.voices[6][40][29], 5); assert.deepEqual(Array.from(sim.mem.voices[6][0]), before);
  const named = V.setName(Uint8Array.from(ctx.data.voice), 'New'), out = V.nameField.send(named, ctx, ctx.data.voice); api.send(out); ctx.data.voice = named; assert.equal(F.nameOf('voice')(sim.mem.voices[6][40]), 'New'); assert.equal(V.warning(ctx), null);
  // the list of memories
  V.target.options(ctx); assert.equal(V.target.value(), '6:40'); V.target.set('6:7'); assert.deepEqual(await o.get(V), sim.mem.voices[6][7]); assert.match(V.sendAll.question(ctx.data.voice, ctx), /I-MX 8/);
  // a wave of another memory: the whole voice goes
  const whole = o.set(V, 'w1source', 2); assert.equal(whole[0].length, 178); assert.deepEqual(sim.mem.voices[6][7], ctx.data.voice);
  assert.equal(o.set(V, 'w2source', 3)[0].length, 178); assert.equal(sim.mem.voices[6][7][46], 255); assert.ok(view(by(V, 'w2wave'), ctx.data.voice, ctx).hidden);
});

test('the preset copies take their six settings, the wave memories whole voices', async () => {
  const o = open(), { ctx, sim, api } = o;
  await o.get(V, () => V.slots.fetch(api, 9, 4)); assert.equal(o.set(V, 'pan', 7).length, 1); assert.equal(sim.mem.voices[9][4][1], 39);
  assert.ok(view(by(V, 'w1cutoff'), ctx.data.voice, ctx).readOnly); assert.ok(!V.slots.writable(9) && !V.slots.writable(3) && V.slots.writable(21));
  api.send(V.sendAll.build(V.init(), ctx)); assert.deepEqual(Array.from(sim.mem.voices[9][4].subarray(0, 6)), Array.from(V.init().subarray(0, 6)));
  const d = V.setName(V.init(), 'Wave X'); d[0x2e] = 60; api.send(V.slots.store(21, 5, ctx, d)); assert.deepEqual(sim.mem.voices[21][5], d); assert.ok(await V.slots.stored(api, 21, 5, d));
  const off = V.init(); assert.match(V.slots.storeQuestion(21, 5, ctx, off), /select it there/); api.send(V.slots.store(21, 5, ctx, off)); assert.ok(await V.slots.stored(api, 21, 5, off)); assert.doesNotMatch(V.slots.storeQuestion(6, 5, ctx, off), /choose it/);
  ctx.data.voice = off; V.slots.store(21, 5, ctx, off); assert.deepEqual(o.set(V, 'level', 3), [], 'the unit\'s voice differs: read it again');
});

test('a kit: its keys, its second voices, its names from the lists', async () => {
  const o = open(), { ctx, sim, api } = o, d = await o.get(K);
  assert.equal(K.kit.maps(d)[0].kit.notes.length, 49); assert.ok(K.kit.param('kit', 'voice2', 35 + 23)); assert.equal(K.kit.param('kit', 'voice2', 35 + 24), undefined);
  o.set(K, 'v1_3_bank', 4); o.set(K, 'v1_3_voice', 21); assert.equal(K.kit.maps(d)[0].kit.notes[3].label, 'LP Cow1'); assert.deepEqual(sim.mem.kits[1][0], d);
  o.set(K, 'v1_3_bank', 23); assert.ok(view(by(K, 'v1_3_voice'), d, ctx).hidden);
  api.send(K.slots.store(1, 63, ctx, d)); assert.deepEqual(sim.mem.kits[1][63], d);
  const names = []; await K.slots.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 64); assert.equal(names[1], 'Demo Kit 2');
  const waves = []; await V.slots.scanBank(api, 21, (i, n) => { waves[i] = n; }); assert.equal(waves.length, 32);
});

test('the device number stays; nothing dangerous is ever built', async () => {
  const o = open(), { ctx, sim, api, sent } = o, d = await o.get(S);
  assert.ok(by(S, 'device').readOnly); assert.deepEqual(S.sendParam(by(S, 'device'), 0, d, ctx), null);
  d[F.SYS.device] = 9; api.send(S.sendAll.build(d, ctx)); assert.equal(sim.mem.system[F.SYS.device], 1);
  for (const b of sent) assert.ok(!(b[3] === 0x18) && !(b[3] === 0x30 && b[4] === 4 && b[7] === 7 && b[8] === 0x25));
  assert.ok(!def.requests.concat(fullDumpSteps(def, ctx)).some((r) => /VT|VA|VL|0017/.test(String.fromCharCode(...r.bytes(ctx)))));
});

test('the complete dump: every memory, one entry a bank, each part one item', () => {
  const o = open(), msgs = fullDumpSteps(def, o.ctx).flatMap((s) => { const r = (o.sim.handle(Uint8Array.from(s.bytes(o.ctx))) ?? []).map((x) => Uint8Array.from(x)); assert.ok(s.accept(r[0]), s.label); return r; });
  const items = def.libraryItems(msgs, o.ctx); assert.equal(items.length, 128 + 96 + 64 + 4); assert.equal(new Set(items.map((i) => i.key)).size, items.length);
  for (const it of items) { if (!it.object) continue; const obj = def.objects.find((x) => x.key === it.object); assert.ok(obj.fromSyx(it.msgs), it.key); }
  assert.equal(items.find((i) => i.key === 'voice-21-3').label, 'Voice W-S2 4');
});

test('sounds of its own come back exactly; others are translated and told', () => {
  const o = open(), { sim } = o;
  for (const [obj, d] of [[V, sim.mem.voices[6][4]], [K, sim.mem.kits[1][2]], [M, sim.mem.multi]]) { const c = JSON.parse(JSON.stringify(obj.toCommon(d))); assert.deepEqual(obj.fromCommon(c, obj.init()).data, d); }
  const plain = V.toCommon(sim.mem.voices[6][1]); delete plain.extra; const back = V.fromCommon(plain, V.init()); assert.deepEqual([back.data[20], back.data[23], back.data[25] & 63, back.data[26]], [sim.mem.voices[6][1][20], sim.mem.voices[6][1][23], 0, sim.mem.voices[6][1][26]]);
  const x = V.fromCommon({ kind: 'patch', name: 'Synth', osc: [{ wave: 'saw', coarse: 0, level: 1 }, { wave: 'noise', level: 0.5 }, { wave: 'sine', level: 0.2 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.3, envDepth: 0.5, env: { decay: 0.4 } }, amp: { env: { attack: 0, decay: 0.5, sustain: 0, release: 0.2 } } }, V.init());
  assert.deepEqual([x.data[20], x.data[46], x.data[28] & 7, x.data[29]], [131, 97, 2, 64]); assert.ok(x.report.dropped.some((t) => /oscillator/.test(t)));
  const k = K.fromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 36, name: 'Kick' }, { note: 38, name: 'Snare 1' }, { note: 42, name: 'Closed HH' }, { note: 56, name: 'LP Cow2' }, { note: 100, name: 'Far' }] }, K.init());
  assert.deepEqual([1, 3, 7, 21].map((n) => K.kit.maps(k.data)[0].kit.notes[n].label), ['DR Pop1', 'DR HiPop', 'HH RYCl1', 'LP Cow2']); assert.ok(k.report.dropped.some((t) => /outside/.test(t)));
  const m = M.fromCommon({ kind: 'performance', parts: [{ on: true, channel: 9, rhythm: true, name: 'Rock 2' }, { on: true, channel: 0, name: 'BA Softa', level: 1 }] }, M.init()); assert.deepEqual([F.modeOf(m.data, 9), F.modeOf(m.data, 0), F.modeOf(m.data, 3)], [0, 1, 2]);
  // every preset voice the translator names is in the lists
  assert.ok(voiceNamed('DR Pop1', 0) && !voiceNamed('No such'));
});
