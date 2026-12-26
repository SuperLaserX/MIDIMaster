// The TD-8 editor against the unit's own program (OS 1.10 in tools/roland/td/td8.mjs): its messages, its limits, its trigger types, its sequencer
// memory. Skipped without the firmware image; what the unit holds is read here and never kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { _test } from '../js/devices/defs/roland-td8.js';
import * as M from '../js/devices/defs/roland-td8-model.js';
import * as S from '../js/devices/defs/roland-td8-seq.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = new URL('../tools/roland/td/td8.mjs', import.meta.url);
const T = existsSync(fileURLToPath(tool)) ? await import(tool) : null, skip = !T?.haveTd8() ? 'no TD-8 firmware here' : false;
const { upTo, D } = M, ID = 0x10, KEYS = Object.keys(M.OBJECTS), obj = (k) => def.objects.find((o) => o.key === k);
const unit = () => new T.Td8().reset();
const own = (u, key, n) => [M.request(ID, key, n)].flat().flatMap((m) => u.midi(m).map((x) => Uint8Array.from(x)));
const ask = (u, key, n) => { const got = own(u, key, n), l = [...M.gather(got).values()]; assert.equal(l.length, 1, key); assert.ok(l[0].whole, key); return l[0].data; };
const tell = (u, l) => l.forEach((m) => u.midi(m));
let shared; const one = () => (shared ??= unit()); // for what only reads

test('who it is, and its answers to every request of the editor', { skip }, () => {
  const u = one(), id = u.midi(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.equal(id.length, 1);
  assert.deepEqual([...id[0].subarray(5, 8)], [0x41, ...def.identity.family]);
  for (const r of def.requests.filter((q) => !/pattern|song/i.test(q.label))) { const got = u.midi(r.bytes({ deviceId: ID })).map((m) => Uint8Array.from(m)); assert.ok(got.length && got.every(r.accept), r.label); assert.ok(typeof r.expect === 'function' ? r.expect(got) : got.length === r.expect, `${r.label} ${got.length}`); }
});

test('whole messages with a wrong header: no answer, nothing stored', { skip }, () => {
  const u = unit(), model = def.sysex.model, was = ask(u, 'kit', 3), d = M.putName(Uint8Array.from(was), 'Header'), msgs = M.messages('kit', 3, d, ID);
  for (const r of [M.request(ID, 'kit', 3)].flat()) for (const [what, m] of wrongHeaders(r, model)) assert.equal(u.midi(m).length, 0, `a request with ${what}`);
  for (const m of msgs) for (const [what, bad] of wrongHeaders(m, model)) { assert.equal(u.midi(bad).length, 0, what); assert.deepEqual(ask(u, 'kit', 3), was, `a write with ${what}`); }
  tell(u, msgs); assert.deepEqual(ask(u, 'kit', 3), d);
});

test('its factory memory: every value is one the editor can show', { skip }, () => {
  const u = one(), bad = new Set();
  for (const key of KEYS) for (let n = 0; n < Math.min(M.OBJECTS[key].count, 24); n++) {
    const d = ask(u, key, n); assert.deepEqual(M.messages(key, n, d, ID).map(M.parse), own(u, key, n).map(M.parse), `${key} ${n} cut as the unit cuts it`);
    for (const p0 of obj(key).params) {
      const p = { ...p0, ...p0.dynamic?.(d, {}) }; if (p.hidden) continue;
      const v = readParam(d, p), { min, max } = paramRange(p); if (!(p.options?.length ? p.options.some(([x]) => x === v) : v >= min && v <= max)) bad.add(`${key} ${p.key} = ${v} (${n})`);
    }
  }
  assert.deepEqual([...bad].slice(0, 12), []);
});

test('it stores what the editor sends, whole and change by change', { skip }, () => {
  const u = unit();
  for (const key of KEYS) {
    const last = M.OBJECTS[key].count - 1, was = ask(u, key, last), near = last ? ask(u, key, last - 1) : null, d = obj(key).init();
    tell(u, M.messages(key, last, d, ID)); assert.deepEqual(ask(u, key, last), d, key);
    for (const p of obj(key).params.filter((_, i) => i % 9 === 0)) {
      const q = { ...p, ...p.dynamic?.(d, {}) }; if (q.hidden) continue;
      const { min, max } = paramRange(q), v = q.options?.length ? q.options.at(-1)[0] : readParam(d, q) === max ? min : max, before = d.slice(); writeParam(d, p, v);
      tell(u, M.changes(key, last, before, d, ID));
    }
    assert.deepEqual(ask(u, key, last), d, `${key} after single changes`); tell(u, M.changes(key, last, d, was, ID)); assert.deepEqual(ask(u, key, last), was, `${key} back`);
    if (near) assert.deepEqual(ask(u, key, last - 1), near, `${key} next to it`);
  }
  assert.deepEqual(u.errors, []);
});

test('its instruments and trigger types are the editor\'s', { skip }, () => {
  const u = unit(), img = u.read(T.BASE, 0x60000), text = Buffer.from(img).toString('latin1');
  for (const i of [0, 90, 324, 679, 1022]) assert.ok(text.includes(M.instName(i).padEnd(8).slice(0, 8)), M.instName(i));
  // a type chosen on the unit gives the bank the editor makes, on every input that takes it
  let same = 0;
  for (const p of [0, 2, 5, 7, 11]) for (const t of upTo(D.TYPE_VALUES.length)) {
    u.set(0x00010000 | (p << 8), 1); const d = ask(u, 'trig', 1); u.set(0x00010000 | (p << 8), t); const got = ask(u, 'trig', 1); if (got[p * 17] !== t) continue;
    M.setType(d, p, t); assert.deepEqual(got, d, `input ${p + 1}, type ${t}`); same++;
  }
  assert.ok(same > 80, `${same} types tried`);
});

test('patterns: written alone, read back, the others untouched', { skip }, () => {
  const u = unit(), all = u.midi(S.requestAll(ID)).map((m) => Uint8Array.from(m)), g = S.gather(all);
  assert.equal(g.pattern.size, 100); assert.equal(g.song.size, 50); assert.ok([...g.pattern.values(), ...g.song.values()].every((o) => o.whole));
  const p = { ...S.toModel(S.blankPattern(41)), length: 4 * 768, tempo: 141, events: upTo(120).map((i) => ({ part: S.PART_KEYS[i % 6], tick: i * 25, note: i % 6 === 5 ? S.DRUM_NOTES[i % 23] : 30 + (i % 60), vel: 1 + i, gate: 12 + i * 9 })) };
  const q = S.fromModel(p, S.blankPattern(41), 41); tell(u, S.messages('pattern', 41, q, ID));
  const after = S.gather(u.midi(S.requestAll(ID)).map((m) => Uint8Array.from(m)));
  assert.deepEqual(after.pattern.get(41).body, q.body); assert.deepEqual(S.toModel(after.pattern.get(41)).events, S.toModel(q).events);
  for (const kind of ['pattern', 'song']) for (const [n, o] of g[kind]) if (kind === 'song' || n !== 41) assert.deepEqual(after[kind].get(n), o, `${kind} ${n}`);
});

test('songs: written with the next song\'s name in the last bytes', { skip }, () => {
  const u = unit(), read = () => S.gather(u.midi(S.requestAll(ID)).map((m) => Uint8Array.from(m))), was = read();
  const api = { g: { ctx: { deviceId: ID, loaded: new Set() }, objectData: {}, emit() {}, setBusy() {}, client: { request: async (m, o) => { const got = u.midi(m).map((x) => Uint8Array.from(x)).filter((r) => o.collect(null, r)); assert.ok(!o.complete || o.complete(got)); return { messages: got }; }, send: async (m) => { u.midi(m); } } }, toast() {}, refresh() {}, confirm: async () => true }; api.ctx = api.g.ctx; api.g.loadedKeys = api.ctx.loaded;
  return (async () => {
    await def.groove.songs.read(api, 5); const s = def.groove.songs.open(api, 5), steps = upTo(99).map((i) => ({ pattern: (i * 8) % 800, transpose: (i % 49) - 24 }));
    def.groove.songs.keep(api, 5, { ...s, name: 'Mine', steps }); await _test.sendSequences(api);
    const now = read(); assert.deepEqual(S.songModel(now.song.get(5)).steps.map((x) => [x.pattern, x.transpose]), steps.map((x) => [x.pattern, x.transpose || 0])); assert.equal(S.songModel(now.song.get(5)).name, 'MINE');
    for (const [n, o] of was.song) if (n !== 5) assert.equal(M.nameOf(now.song.get(n).head), M.nameOf(o.head), `song ${n}`);
    for (const [n, o] of was.pattern) assert.deepEqual(now.pattern.get(n), o, `pattern ${n}`);
  })();
});

test('channel pressure, a message no manual names: its routine sets the six values of the channel, in GM mode only', { skip }, () => {
  const u = unit(), o = obj('pressure'), PTR = 0x01005000, REC = 0x01005100, d = Uint8Array.of(9, 88, 70, 30, 11, 12, 13), asked = [];
  u.c.low.set(0x7fe6, (ch) => { asked.push(ch ?? u.c.r[4]); return PTR; }); u.c.w32(PTR, REC);
  const got = () => [0, 1, 2, 5, 6, 7].map((i) => u.c.r8(REC + 0x22c + i));
  const gm = obj('setup').params.find((p) => p.label === 'GM mode'), s = ask(u, 'setup', 0), was = s.slice(), [m] = o.sendAll.build(d, { deviceId: ID });
  writeParam(s, gm, 0); tell(u, M.changes('setup', 0, was, s, ID)); u.midi(m); assert.deepEqual(got(), [0, 0, 0, 0, 0, 0]);
  const off = s.slice(); writeParam(s, gm, 1); tell(u, M.changes('setup', 0, off, s, ID)); u.midi(m); assert.deepEqual(got(), [...d.subarray(1)]);
  u.midi(o.sendAll.build(Uint8Array.of(9, 127, 0, 0, 0, 0, 0), { deviceId: ID })[0]); assert.equal(got()[0], 88);
  u.midi(o.sendAll.build(o.init(), { deviceId: ID })[0]); assert.deepEqual(got(), [...o.init().subarray(1)]);
});
