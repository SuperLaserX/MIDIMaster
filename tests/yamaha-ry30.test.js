// Yamaha RY30 editor (js/devices/defs/yamaha-ry30*.js): the messages, the memory's bytes, the demo unit, sending changes, the groove
// models, the library and the translator. The checks against the unit's own OS: yamaha-ry30-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-ry30.js';
import * as F from '../js/devices/defs/yamaha-ry30-format.js';
import * as S from '../js/devices/defs/yamaha-ry30-model.js';
import { WAVES, CUTOFF, VOICE_NAMES, PRESET_PATTERNS } from '../js/devices/defs/yamaha-ry30-data.js';
import { ry30Simulator, demoMemory } from '../js/devices/defs/yamaha-ry30-sim.js';
import { songStepPatterns, flattenSong, songToSmf } from '../js/devices/generic/groove/model.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const eq = (a, b, m = 'the same bytes') => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key), voice = obj('voice'), memory = obj('memory'), ctx0 = { deviceId: 0 };

/** g and api with the demo unit behind them. */
function device(sim = def.simulate(), { confirm = true, fail = null } = {}) {
  const sent = [], said = [];
  const run = (b) => { sent.push(Array.from(b)); return (sim.handle(Uint8Array.from(b)) || []).map((x) => Uint8Array.from(x)); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = fail?.(b) ? null : run(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 };
  const api = { g, data: null, ctx, confirm: async () => confirm, toast: (t) => said.push(t), refresh() {}, send: (ms) => { for (const m of ms) run(m); } };
  return { sim, g, api, ctx, sent, said, st: S.stateOf(g) };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('RY30: parameters read back what is written and touch no other', () => {
  for (const o of def.objects.filter((x) => ['voice', 'setup', 'channels', 'pads'].includes(x.key))) for (const p of o.params) {
    const d = o.init(), before = o.params.map((q) => readParam(d, q)), r = paramRange(p);
    const vals = p.options ? p.options.map(([v]) => v).filter((_v, i, l) => i < 3 || i === l.length - 1) : [r.min, r.max, 0].filter((v) => v >= r.min);
    for (const v of vals) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); }
    o.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
  }
  for (const o of def.objects) { assert.equal(o.init().length, o.size ?? o.init().length, o.key); if (o.params) assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); }
  assert.deepEqual([WAVES.length, VOICE_NAMES.length, CUTOFF.length, PRESET_PATTERNS.length], [174, 96, 128, 100]);
});

test('RY30: every byte of a voice and of the memory head has a place in the editor', () => {
  const seen = new Set([13, 14, 15]); // the unit writes 255 there and reads them nowhere
  for (const p of voice.params) for (const i of p.covers ?? [p.offset]) seen.add(i);
  for (let i = 5; i < 13; i++) seen.add(i);
  eq([...seen].sort((a, b) => a - b), Array.from({ length: F.VOICE_SIZE }, (_, i) => i));
  for (const [key, p] of Object.entries(S.PAGES)) {
    const h = S.plainHead(), d = p.from(h);
    assert.equal(d.length, p.size, key);
    p.into(h, d); eq(h, S.plainHead(), key);
    const o = obj(key), used = new Set(o.params.map((q) => q.offset));
    for (const f of o.nameField ?? []) { const x = Uint8Array.from(d), y = Uint8Array.from(d); f.set(x, 'x'.repeat(f.length)); f.set(y, 'y'.repeat(f.length)); x.forEach((v, i) => { if (v !== y[i]) used.add(i); }); }
    assert.equal(used.size, p.size, `${key}: bytes with a control`);
  }
});

test('RY30: messages', () => {
  const d = S.plainVoice(3), v = F.parseVoice(Uint8Array.from(F.voiceMessage(ctx0, 3, d)));
  assert.equal(v.to, 3); eq(v.data, d);
  const m = demoMemory(), bytes = F.buildMemory(m), msg = Uint8Array.from(F.memoryMessage({ deviceId: 4 }, bytes));
  assert.equal(msg[2], 4); assert.ok(msg.every((b, i) => b < 128 || i === 0 || i === msg.length - 1));
  eq(F.memoryBytes(msg), bytes); eq(F.buildMemory(F.parseMemory(bytes)), bytes);
  const bad = Uint8Array.from(msg); bad[100] ^= 1; assert.equal(T.isRaw(bad), false);
  assert.equal(T.isRaw(msg.slice(0, 5000)), false);
  assert.match(def.describe(msg), /whole memory$/); assert.match(def.describe(bad), /damaged/); assert.match(def.describe(Uint8Array.from(F.askVoice(ctx0, 100))), /C04/);
  assert.ok(def.isRequest(Uint8Array.from(F.askMemory(ctx0)))); assert.ok(!def.isRequest(msg)); assert.ok(def.recognise(msg)); assert.ok(!def.recognise(Uint8Array.from([0xf0, 0x43, 0, 9, 1, 2, 0xf7])));
});

test('RY30: nothing the editor sends is the test message', async () => {
  const d = device(); await fast(() => T.readMemory(d.api));
  for (const r of def.requests) d.sent.push(r.bytes(d.ctx));
  for (const o of def.objects) for (const a of (o.actions ?? []).filter((x) => !/firmware/i.test(x.label))) { d.api.data = d.g.objectData[o.key]; await fast(() => a.run(d.api)); }
  assert.ok(d.sent.length > 5);
  for (const m of d.sent) assert.ok(!(m[1] === 0x43 && m[2] >> 4 === 1 && m[3] !== 0x30), m.slice(0, 6).join(' '));
});

test('RY30 voice: live only while the page is what the voice holds', async () => {
  const d = device(), { api, ctx, g } = d, p = voice.params.find((x) => x.key === 'level');
  voice.target.options(ctx); voice.target.set('5');
  let data = voice.init(); g.setObjectData('voice', data);
  writeParam(data, p, 10); assert.equal(voice.sendParam(p, 10, data, ctx), null); assert.match(voice.warning(ctx), /has been read/);
  data = await voice.fetch(api); g.setObjectData('voice', data); assert.equal(voice.warning(ctx), null);
  writeParam(data, p, 11); g.setObjectData('voice', data);
  const out = voice.sendParam(p, 11, data, ctx); assert.equal(out.length, 1); d.sim.handle(Uint8Array.from(out[0])); assert.equal(F.voiceIn(d.sim.state.bytes, 5)[0], 11);
  const other = S.plainVoice(9); g.setObjectData('voice', other); assert.equal(voice.sendParam(p, 63, other, ctx), null); assert.match(voice.warning(ctx), /not what I05 holds/);
  for (const m of voice.sendAll.build(other, ctx)) d.sim.handle(Uint8Array.from(m));
  eq(F.voiceIn(d.sim.state.bytes, 5), other); assert.equal(voice.warning(ctx), null);
  const card = await voice.slots.fetch(api, 'C', 4); g.setObjectData('voice', card);
  assert.notEqual(voice.warning(ctx), null, 'a card voice is not stored by an edit');
  for (const m of voice.slots.store('I', 7, ctx, card)) d.sim.handle(Uint8Array.from(m));
  assert.equal(await voice.slots.stored(api, 'I', 7, card), true); assert.equal(voice.warning(ctx), null);
});

test('RY30: changes wait, go together, and what changed on the unit stays', async () => {
  const d = device(), { api, g, st } = d; await fast(() => T.readMemory(api));
  assert.equal(def.groove.batch.pending(api).length, 0);
  const pads = Uint8Array.from(g.objectData.pads); pads[13] = 77; obj('pads').nameField[1].set(pads, 'Mine'); g.setObjectData('pads', pads);
  S.keep(st, 'patterns', 40, S.patternOf({ ...S.patternModel(null, st), name: 'New', events: [{ part: 'D', tick: 24, note: S.voiceNotes(st)[9], vel: 100, pitch: -3, pan: 5 }] }, st));
  S.keep(st, 'songs', 3, S.songOf({ name: 'S', steps: [{ pattern: 40 }, { pattern: 150 }] }));
  assert.deepEqual(def.groove.batch.pending(api).map((x) => x.label), ['Pattern 040', 'Song 03', 'Pad banks']);
  const now = F.parseMemory(d.sim.state.bytes); now.patterns[41] = { ...now.patterns[0], name: 'atunit' }; now.head[0x16e8 - F.BASE] = 33; d.sim.state.bytes = F.buildMemory(now);
  const no = device(d.sim, { confirm: false }); await fast(() => T.readMemory(no.api)); assert.equal(await fast(() => def.groove.batch.send(no.api)), null);
  assert.deepEqual(await fast(() => def.groove.batch.send(api)), []);
  const got = F.parseMemory(d.sim.state.bytes);
  assert.equal(got.patterns[40].name, 'New   '); assert.equal(got.patterns[41].name, 'atunit');
  assert.deepEqual([got.head[0x16e8 - F.BASE], got.head[0x16e8 - F.BASE + 13]], [33, 77]);
  assert.deepEqual(F.readPattern(got.patterns[40].data, 0, 96).hits.map(({ tick, voice: v, vel, pitch, pan }) => [tick, v, vel, pitch, pan]), [[24, 9, 51, -3, 5]]);
  assert.equal(def.groove.batch.pending(api).length, 0); assert.ok(st.before);
  st.playing = true; S.keep(st, 'songs', 4, S.songOf({ name: 'S', steps: [{ pattern: 1 }] })); await assert.rejects(fast(() => def.groove.batch.send(api)), /Stop playing/); st.playing = false;
  const broken = device(def.simulate(), { fail: (b) => b[3] === 0x7e }); await assert.rejects(fast(() => T.readMemory(broken.api)), /did not send its memory/);
});

test('RY30: patterns and songs round trip through the groove models', () => {
  const { st } = device(); st.copy = demoMemory();
  st.copy.patterns.forEach((p, i) => { const back = S.patternOf(S.patternModel(p, st, i), st, p); eq(back.data ?? [], p.data ?? F.writePattern([], F.patternTicks(p)) ?? [], `pattern ${i}`); assert.deepEqual([back.name, back.meter, back.flags], [p.name, p.meter, p.flags]); });
  const s = st.copy.songs[0], m = S.songModel(s, 0); eq(S.songOf(m).data, s.data);
  assert.deepEqual(m.steps.map((x) => x.pattern), [0xf0, 0, 1, 0xf1, 0xf2, 3, 5]);
  assert.deepEqual(S.playOrder(m.steps), [1, 2, 1, 2, 5, 6]);
  assert.throws(() => F.buildMemory({ ...st.copy, songs: st.copy.songs.map((x) => ({ ...x, data: new Uint8Array(100).fill(1) })) }), /./);
  const long = Array.from({ length: 12 }, (_, k) => ({ tick: 100 * k, voice: k, vel: k + 1 })), total = 1200;
  assert.deepEqual(F.readPattern(F.writePattern(long, total), 0, total).hits.map((x) => [x.tick, x.voice, x.vel]), long.map((x) => [x.tick, x.voice, x.vel]));
});

test('RY30 groove pages: open, keep, song to MIDI file', async () => {
  const { api, st } = device(), G = def.groove; await fast(() => T.readMemory(api));
  assert.equal(G.kits('voices', api).map.length, 128); assert.equal(new Set(G.kits('voices', api).map.map((x) => x.note)).size, 128);
  const p = G.patterns.open(api, 'U', 2); assert.ok(p.events.length > 10); G.patterns.keep(api, 'U', 2, p); assert.equal(st.patterns.size, 0, 'an opened pattern is no change');
  assert.equal(G.patterns.open(api, 'P', 0), null); await assert.rejects(G.patterns.read(api, 'P', 0), /Load from firmware/);
  const song = G.songs.open(api, 0); G.songs.keep(api, 0, song); assert.equal(st.songs.size, 0);
  const pats = songStepPatterns ? song.steps.map((x) => G.songs.pattern(api, x.pattern)) : []; assert.deepEqual(pats.map((x) => x.length), [0, 192, 192, 0, 0, 192, 192]);
  assert.match(G.songs.slotNote(api, 0, song).text, /2 3 2 3 6 7/);
  assert.equal(typeof G.preview.note, 'string'); assert.equal(await G.preview.prepare(api, p), true); await G.preview.finish(api);
  const hit = { note: S.voiceNotes(st)[4], pitch: -12, decay: 5, pan: 32, filter: -63, balance: 1 };
  assert.deepEqual(G.preview.beforeNote(null, hit, 2), [[0xe2, 0, 52], [0xb2, 17, 68], [0xb2, 10, 127], [0xb2, 16, 0], [0xb2, 8, 64]]); assert.deepEqual(G.preview.beforeNote(null, { note: hit.note }, 2), []);
  st.copy.head[0x1bf9 - F.BASE] = 0; await G.preview.prepare(api, p); assert.deepEqual(G.preview.beforeNote(null, hit, 2), [], 'not with OPTION PARAMETER off'); await G.preview.finish(api);
  st.copy.head[0x1855 - F.BASE] = 0; await assert.rejects(G.preview.prepare(api, p), /No MIDI channel/);
  assert.ok(flattenSong && songToSmf);
});

test('RY30 library: a memory opens as itself and its voices', () => {
  const msg = Uint8Array.from(F.memoryMessage(ctx0, F.buildMemory(demoMemory()))), items = def.libraryItems([msg], ctx0);
  assert.equal(items.length, 97); assert.equal(items[0].object, 'memory'); assert.match(items[0].name, /6 patterns/);
  for (const x of items.slice(1)) eq(F.parseVoice(x.msgs[0]).data, x.data);
  const c = memory.toCommon(items[0].data), r = memory.fromCommon(c, memory.init()); eq(r.data ?? r, items[0].data);
});

test('RY30 translator: a voice comes back whole, a synth patch gives a playable voice', () => {
  const d = S.plainVoice(12), c = voice.toCommon(d), r = voice.fromCommon(c, voice.init()); eq(r.data, d);
  const x = voice.fromCommon({ model: c.model, kind: 'patch', name: 'Lead\\~x', osc: [{ wave: 'saw' }, { wave: 'square', fine: 7 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.4, slope: 24 }, amp: { env: { attack: 0, decay: 0.4, sustain: 0 } } }, voice.init());
  assert.equal(WAVES[x.data[F.WAVE[0]]] !== undefined, true); assert.equal(x.data[F.WAVE[0] + 6], 2); assert.equal(x.data.length, 46);
  assert.ok([...x.data.slice(5, 13)].every((b) => b >= 32 && b < 126 && b !== 92), 'only letters the unit shows');
});

test('RY30 demo unit: silent while it plays, and for another device number', () => {
  const sim = ry30Simulator(), ask = Uint8Array.from(F.askMemory(ctx0));
  assert.equal(sim.handle(ask).length, 1); assert.equal(sim.handle(Uint8Array.from(F.askMemory({ deviceId: 3 }))).length, 0);
  sim.handle(Uint8Array.from(F.syncMessage(ctx0, 1))); sim.handle(Uint8Array.of(0xfa)); assert.equal(sim.handle(ask).length, 0); sim.handle(Uint8Array.of(0xfc)); assert.equal(sim.handle(ask).length, 1);
});
