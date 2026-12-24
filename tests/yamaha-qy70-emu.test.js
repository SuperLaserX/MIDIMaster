// Yamaha QY70: the editor's messages against the unit's own operating system 1.10 in the project's H8/300H emulator
// (tools/yamaha/qy70_emu.mjs). Skipped without the firmware image (re/yamaha/qy/img/qy70.bin). Emulator only, no hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-qy70.js';
import * as F from '../js/devices/defs/yamaha-qy700-files.js';
import * as Q from '../js/devices/defs/yamaha-qy70-format.js';
import * as S from '../js/devices/defs/yamaha-qy70-seq.js';
import * as W from '../js/devices/defs/yamaha-qy70-work.js';
import * as X from '../js/devices/defs/yamaha-qy70-xg.js';
import { demoSong, demoStyle } from '../js/devices/defs/yamaha-qy70-demo.js';

const TOOL = new URL('../tools/yamaha/qy70_unit.mjs', import.meta.url);
const { qy70, HERE } = existsSync(TOOL) ? await import(TOOL.href) : { HERE: false };
const opt = { skip: HERE ? false : 'no firmware image', timeout: 600000 };
const ctx = () => ({ deviceId: 0, data: {}, loaded: new Set() });
const bytes = (x) => Array.from(x);
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };

const inBulk = (u, fn) => { u.say(Q.enterBulk(), 50); assert.equal(Q.statusOf(u.say(Q.askStatus(), 60)[0]), true); try { return fn(); } finally { u.say(Q.leaveBulk(), 1000); } };
const song = (u, no) => Q.readMessages(u.say(Q.askSong(no), 9000)).songs[0] ?? null;
const style = (u, no) => Q.readMessages(u.say(Q.askStyle(no), 9000)).styles[0] ?? null;
function read(u, key) {
  const msgs = X.BLOCKS[key].filter((b) => !b.unread).map((b) => { const r = u.say(X.xgRequest(ctx(), b.addr), 50); assert.equal(r.length, 1, `${key} ${b.addr}`); return r[0]; });
  return X.applyMessages(key, msgs, X.INIT[key](), { answers: true }).data;
}
const sendAll = (u, key, d) => u.send(def.objects.find((o) => o.key === key).sendAll.build(d, ctx()), 60);

test('identity, and a song and a style sent and read back equal', opt, () => {
  const u = qy70();
  assert.deepEqual(u.say([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 60)[0], [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 2, 0x55, 0, 0, 0, 1, 0xf7]);
  const s = demoSong(0), y = demoStyle(0);
  W.setMeters(s, [{ measure: 0, meter: 0x1c }, { measure: 2, meter: 0x24 }]);
  W.setTempos(s, 98.5, [{ tick: 3840, tempo: 133.3 }]);
  y.phrases[47] = F.writePhrase({ ...W.newPhrase(y, 4), measures: 8, length: 8 * 1920, events: Array.from({ length: 200 }, (_, i) => ({ tick: i * 70, note: 40 + (i % 40), vel: 1 + (i % 127), gate: 1 + i * 9 })) });
  inBulk(u, () => {
    assert.equal(song(u, 5), null, 'an empty place gives no answer');
    u.send([...Q.messagesOf('songs', s), ...Q.messagesOf('styles', y)]);
    assert.ok(S.sameItem(song(u, 0), s)); assert.ok(S.sameItem(style(u, 0), y));
    const { lists } = Q.readMessages([Q.askSongList(), Q.askStyleList(0), Q.askStyleList(1)].flatMap((q) => u.say(q, 900)));
    assert.deepEqual([lists.songs[0], lists.styles[0]], [{ no: 0, name: 'DEMO', blocks: Q.blocksUsed(s) }, { no: 0, name: 'DEMO', blocks: Q.blocksUsed(y) }]);
    // a shorter song replaces all of it
    const e = Q.emptySong(0); e.tracks[3] = F.writeTrack({ events: [{ tick: 0, note: 60, vel: 100, gate: 100 }], length: 1920 });
    u.send(Q.songMessages(e));
    assert.ok(S.sameItem(song(u, 0), e));
  });
});

test('Utility settings: written and read back; outside bulk mode nothing is taken', opt, () => {
  const u = qy70();
  let s;
  inBulk(u, () => { s = Q.readMessages(u.say(Q.askSettings(), 400)).settings; });
  const t = Uint8Array.from(s); t[0] = 3; t[1] = 1; t[3] = t[5] = 4; t[4] = t[6] = 100;
  u.send([Q.settingsMessage(t)]);
  inBulk(u, () => {
    assert.deepEqual(Q.readMessages(u.say(Q.askSettings(), 400)).settings, s);
    u.send([Q.settingsMessage(t)]);
    assert.ok(S.sameSettings(Q.readMessages(u.say(Q.askSettings(), 400)).settings, t));
  });
});

test('a whole send of parts, effects or drum setups goes into the song the unit shows (sendAll.memory: true)', opt, () => {
  for (const key of ['parts', 'effects', 'drums']) {
    const u = qy70();
    inBulk(u, () => u.send(Q.songMessages(demoSong(0))));
    const before = inBulk(u, () => song(u, 0)), d = read(u, key);
    if (key === 'parts') for (let p = 0; p < 16; p++) for (const a of [0x0b, 0x0e, 0x12, 0x13, 0x18]) d[p * X.PART_SIZE + a] = 1 + rnd(126);
    if (key === 'effects') { d[0x0c] = 33; d[0x2c] = 44; d[0x24] = 55; d[0x58] = 66; }
    if (key === 'drums') for (const n of [36, 38, 42]) for (const a of [2, 4, 5]) d[X.drumAt(0, n, a)] = 1 + rnd(126);
    sendAll(u, key, d);
    const now = inBulk(u, () => song(u, 0));
    assert.notDeepEqual(now.setup, before.setup, key);
    const kept = W.songSounds(now, { parts: read(u, 'parts') })[key];
    if (key === 'parts') for (let p = 0; p < 16; p++) for (const a of Object.keys(Q.PART_AT)) assert.equal(kept[p * X.PART_SIZE + +a], d[p * X.PART_SIZE + +a], `part ${p + 1} ${a}`);
    if (key === 'effects') for (const a of [0x24, 0x58]) assert.equal(kept[a], d[a], `effect ${a}`);
    if (key === 'drums') for (const n of [36, 38, 42]) for (const a of [2, 4, 5]) assert.equal(kept[X.drumAt(0, n, a)], d[X.drumAt(0, n, a)], `drum ${n} ${a}`);
  }
});

test('live data put into a song: stored, loaded by the unit, its tone generator has it', opt, () => {
  const u = qy70(), s = demoSong(0), parts = X.partsInit(), effects = X.effectsInit(), drums = X.drumsInit();
  parts.set([0, 3, 40], X.PART_SIZE + 1);
  for (let p = 0; p < 16; p++) for (const a of Object.keys(Q.PART_AT).map(Number).filter((x) => x > 0x0a && x !== 0x23)) parts[p * X.PART_SIZE + a] = 1 + rnd(126);
  effects[0x40] = 5; effects[0x41] = 0; X.loadType('variation', X.typeOf('variation', effects), effects); effects[0x43] = 99; effects[0x26] = 5;
  for (const n of [36, 51]) drums[X.drumAt(0, n, 2)] = 1 + rnd(126);
  W.setSongSounds(s, { parts, effects, drums });
  inBulk(u, () => { u.send(Q.songMessages(s)); });
  const live = { parts: read(u, 'parts'), effects: read(u, 'effects'), drums: read(u, 'drums') }, is = W.songSounds(s, live);
  assert.deepEqual(bytes(live.parts), bytes(is.parts));
  assert.deepEqual(bytes(live.effects), bytes(is.effects));
  assert.deepEqual(bytes(live.drums.subarray(0, X.DRUM_SIZE)), bytes(is.drums.subarray(0, X.DRUM_SIZE)));
  // and out of the unit again, by the copy the Song page makes
  const back = demoSong(0); W.setSongSounds(back, live);
  assert.deepEqual(bytes(back.setup), bytes(s.setup));
});

test('random live edits: the simulator answers as the unit', opt, () => {
  const u = qy70(), sim = def.simulate(), P = def.objects.flatMap((o) => o.params.map((p) => [o.key, p])).filter(([, p]) => p.addr && p.kind !== 'fxType');
  for (const o of def.objects) { const d = o.init(); sendAll(u, o.key, d); for (const m of o.sendAll.build(d, ctx())) sim.handle(m); }
  const put = (m, wait = 10) => { u.say(m, wait); sim.handle(m); };
  const same = (why) => { for (const [key, blocks] of Object.entries(X.BLOCKS)) for (const b of blocks) { if (b.unread || (key === 'drums' && rnd(6))) continue; const q = X.xgRequest(ctx(), b.addr); assert.deepEqual(u.say(q, 40)[0], bytes(sim.handle(q)[0]), `${why}: ${b.addr}`); } };
  for (let n = 0; n < 40; n++) {
    const t = rnd(5);
    let why;
    if (t < 3) { const [k, p] = P[rnd(P.length)]; if (k === 'effects' && p.dynamic?.(sim.mem.effects)?.hidden) continue; const v = Array.from({ length: p.nibbles || p.size || 1 }, () => rnd(p.nibbles ? 16 : 128)); if (p.nibbles === 4) { v[0] = 0; v[1] &= 7; } why = `${k} ${p.label} ${v}`; put(X.xgSet(ctx(), p.addr, v)); }
    else if (t === 3) { const kind = ['reverb', 'chorus', 'variation'][rnd(3)], e = X.EFFECT_TYPES[kind][rnd(X.EFFECT_TYPES[kind].length)]; why = `${kind} ${e[2]}`; put(X.xgSet(ctx(), [2, 1, { reverb: 0, chorus: 0x20, variation: 0x40 }[kind]], [e[0], e[1]]), 40); }
    else { const p = rnd(16), b = X.BANK_OPTIONS[rnd(X.BANK_OPTIONS.length)][0], l = X.voiceOptions(b >> 7, b & 127), v = l[rnd(l.length)][0]; why = `part ${p} ${b}/${v}`; for (const [a, x] of [[1, b >> 7], [2, b & 127], [3, v]]) put(X.xgSet(ctx(), [8, p, a], [x]), 40); }
    same(why);
  }
});
