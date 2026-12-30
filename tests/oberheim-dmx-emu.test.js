// The Oberheim DMX and DX editors against the units' own programs (DMX OS 4.01, DX OS 2.02 and 3.01) in an emulator
// (tools/oberheim/dmx.mjs). Skipped without the EPROM images (docs/devices/oberheim-dmx.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import dmx from '../js/devices/defs/oberheim-dmx.js';
import dx from '../js/devices/defs/oberheim-dx.js';
import * as M from '../js/devices/defs/oberheim-dmx-memory.js';
import * as S from '../js/devices/defs/oberheim-dmx-model.js';
const { Board, FAST, CLOCK, IMAGES, ALL, hasRoms = () => false } = await import('../tools/oberheim/dmx.mjs').catch(() => ({})); // tools/ is not in the repository
const skip = hasRoms() ? false : 'no EPROM images here', defs = { dmx, dx, dx3: dx }, NAMES = { dmx: 'DMX OS 4.01', dx: 'DX OS 2.02', dx3: 'DX OS 3.01' };
const both = (name, f, which = ['dmx', 'dx']) => { for (const w of which) test(`${NAMES[w]}: ${name}`, { skip }, () => f(w, defs[w], M.MODELS[w === 'dmx' ? w : 'dx'])); }, ALL3 = ['dmx', 'dx', 'dx3'];
const first = {};
/** A unit with an empty memory, in the DATA STORAGE mode. */
function unit(w, clock = FAST) { const b = new Board(w, IMAGES, clock); if (!first[w]) { b.boot(); first[w] = b.mem.slice(); } b.mem.set(first[w]); b.ready(true); return b; }
const seq = (n, x = {}) => M.encodeSeq({ length: Math.max(n, 1), period: 60, unit: 48, beats: 4, hits: Array.from({ length: n }, (_, t) => ({ tick: t, voice: t % 6, level: 1 + (t % 3) })), ...x });
const failed = (b) => (b.m.keysHigh ? /ERRORS/.test(b.text()) : b.text() === '79 50 50 00');
const stored = (b, m) => ({ seqs: Array.from({ length: m.seqs }, (_, i) => b.record('seqs', i)), songs: Array.from({ length: m.songs }, (_, i) => b.record('songs', i)) });
/** Every record in one row from the first byte to the free one: nothing lost, nothing double. */
function sound(b, m) { const mem = stored(b, m), at = M.WHAT.flatMap((k) => mem[k].flatMap((d, i) => (d ? [[b.word(b.m.table[k] + 2 * i), d.length]] : []))).sort((x, y) => x[0] - y[0]); let p = b.m.first; for (const [a, n] of at) { if (a !== p) return false; p += n; } return p === b.word(b.m.free); }

/** The editor on the emulated unit: what it sends goes in at the speed of the cable with its own pauses, SEND ALL is the unit's key. */
function bench(b, def, ask = () => true) {
  const subs = new Set(), sent = [], events = {};
  const g = { def, connected: true, objectData: {}, loadedKeys: new Set(), ctx: null,
    transport: { sim: { panel: () => { b.run(1500); /* DATA COMPLETE goes */ b.midiOut.length = 0; b.key(ALL, 100); b.until(() => b.midiOut.at(-1) === 0xf7 && b.midiOut.at(-2) === 5, 90000); b.run(300); return M.split(Uint8Array.from(b.midiOut)); } }, on: (_t, f) => { subs.add(f); return () => subs.delete(f); }, _reply: (x) => setTimeout(() => [...subs].forEach((f) => f(x)), 0) },
    client: { send: async (x) => { sent.push(x); b.give([...x], def.gapAfter(x)); } },
    on: (e, f) => { (events[e] ??= new Set()).add(f); }, emit() {}, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); }, setBusy() {}, error: (e) => { throw e; } };
  g.ctx = { loaded: g.loadedKeys };
  return { api: { g, ctx: g.ctx, get data() { return g.objectData.memory; }, toast() {}, confirm: async (t) => ask(t) }, sent, st: M.stateOf(g), T: def._test };
}

both('the editor reads, changes, clears and compares; nothing else changes', async (w, def, m) => {
  const b = unit(w), x = bench(b, def), want = M.emptyMemory(m);
  for (const [i, n] of [[0, 9], [1, 40], [7, 200], [m.seqs - 1, 3]]) M.keep(x.st, 'seqs', i, want.seqs[i] = seq(n)); M.keep(x.st, 'songs', 3, want.songs[3] = M.encodeSong({ tempo: 12, steps: [0, 1, 7] }));
  assert.deepEqual(await x.T.sendChanges(x.api), []); assert.ok(x.sent.every((s) => s[3] === 1 || s[3] === 2), 'into empty places: one by one');
  assert.deepEqual(M.differences(want, stored(b, m)), []); assert.ok(sound(b, m));
  M.keep(x.st, 'seqs', 1, want.seqs[1] = seq(90)); M.keep(x.st, 'seqs', 7, want.seqs[7] = seq(20)); M.keep(x.st, 'songs', 3, want.songs[3] = M.encodeSong({ tempo: -9, steps: [1] }));
  assert.deepEqual(await x.T.sendChanges(x.api), []); assert.deepEqual(M.differences(want, stored(b, m)), []); assert.ok(sound(b, m));
  M.keep(x.st, 'seqs', 0, want.seqs[0] = null); M.keep(x.st, 'songs', 4, want.songs[4] = want.songs[3]); assert.deepEqual(await x.T.sendChanges(x.api), []);
  assert.ok(x.sent.some((s) => s[3] === 0)); assert.deepEqual(M.differences(want, stored(b, m)), []); assert.ok(sound(b, m)); assert.equal(x.T.pending(x.api).length, 0);
  b.ready(false); assert.ok(sound(b, m)); assert.deepEqual(M.differences(want, stored(b, m)), []); if (w === 'dmx') assert.match(b.text(), /SELECT SEQ/);
}, ALL3);

both('a full memory goes in with the pauses of the editor and comes back the same', async (w, def, m) => {
  const b = unit(w), x = bench(b, def), full = M.emptyMemory(m); let left = m.memory - 300;
  for (let i = 0; i < m.songs; i += 3) { full.songs[i] = M.encodeSong({ tempo: (i % 199) - 99, steps: Array.from({ length: 1 + i % 9 }, (_, k) => (k * 7 + i) % m.seqs) }); left -= full.songs[i].length; }
  for (let i = 0; left > 800; i += 2) { full.seqs[i % m.seqs] = seq(20 + (i * 37) % 200, { period: 24 + i % 217, unit: M.UNITS[i % M.UNITS.length], beats: 1 + i % 99 }); left -= full.seqs[i % m.seqs].length; }
  x.api.g.setObjectData('memory', M.packAll(m, full)); await def.objects[0].actions[0].run(x.api);
  assert.deepEqual(M.differences(full, stored(b, m)), []); assert.ok(sound(b, m)); assert.deepEqual(M.differences(full, x.st.copy), []);
  b.ready(false); assert.deepEqual(M.differences(full, stored(b, m)), [], 'its own check takes every value'); if (w === 'dmx') assert.match(b.text(), /SELECT SEQ/);
}, ALL3);

both('at the slow clock the speed test stops before anything is lost', async (w, def, m) => {
  const b = unit(w, CLOCK), x = bench(b, def, (t) => !/^Does it show/.test(t) || !failed(b)), old = seq(9), long = seq(400);
  b.give([...M.seqMessage(2, old)], m.gap); b.give([...M.seqMessage(4, old)], m.gap); await x.T.readMemory(x.api);
  M.keep(x.st, 'seqs', 2, null); M.keep(x.st, 'seqs', 5, long);
  assert.equal(await x.T.sendChanges(x.api), null); assert.ok(failed(b)); assert.deepEqual(b.record('seqs', 2), old); assert.deepEqual(b.record('seqs', 4), old); assert.ok(!x.sent.some((s) => s[3] === 0)); assert.equal(x.T.pending(x.api).length, 2);
});

test('DX OS 3.01: its receiver keeps up at the slow clock', { skip }, () => {
  const b = unit('dx3', CLOCK); for (const [i, n] of [[4, 9], [5, 200], [6, 600]]) { b.give([...M.seqMessage(i, seq(n))], M.MODELS.dx.gap); assert.deepEqual(b.record('seqs', i), seq(n)); }
  assert.equal(b.ac.overrun, 0);
});

both('it hears nothing else: other headers, the switches', (w, def, m) => {
  const b = unit(w), one = [...M.seqMessage(6, seq(9))];
  b.give([0xf0, 0x11, ...one.slice(2)], m.gap); b.give([0xf0, 0x10, 4, ...one.slice(3)], m.gap); b.give([0xf0, 0x10, 3, 6, ...one.slice(4)], m.gap); assert.equal(b.record('seqs', 6), null);
  b.protect(true); b.run(700); b.give(one, m.gap); assert.equal(b.record('seqs', 6), null); b.protect(false); b.run(700);
  b.give(one, m.gap); assert.deepEqual(b.record('seqs', 6), seq(9));
  b.ready(false); b.give([...M.seqMessage(8, seq(9))], m.gap); assert.equal(b.record('seqs', 8), null);
}, ALL3);

both('the faults the editor keeps away from', (w, _def, m) => {
  const start = () => { const b = unit(w); for (const [i, n] of [[3, 3], [4, 40], [5, 9]]) b.give([...M.seqMessage(i, seq(n))], m.gap); assert.ok(sound(b, m)); return b; };
  const one = start(); one.give([...M.seqMessage(4, null)], m.gap); assert.ok(!sound(one, m), 'a single empty one');
  const b = start();
  if (w === 'dmx') { b.give([...M.seqMessage(4, seq(9))], m.gap); assert.ok(!sound(b, m) || !M.same(b.record('seqs', 5), seq(9))); return; }
  b.give([...M.seqMessage(6, seq(600))], 3000); b.give([...M.seqMessage(4, seq(120))], 3000); assert.ok(failed(b)); assert.notDeepEqual(b.record('seqs', 4), seq(120));
});

both('every sound plays from its note', (w, _def, m) => {
  const b = unit(w); b.ready(false);
  for (const s of S.SOUNDS[m.id]) {
    const at = 2 * (s.note - 36) + b.m.notes, word = [b.mem[at], b.mem[at + 1]];
    if (s.plays) assert.equal(M.hitOf(...word, s.voice), s.level, s.label);
    b.drums.length = 0; b.send([0x90, s.note, 100]); b.run(60); if (w === 'dmx') assert.deepEqual(b.drums.map((x) => x[1] === 0x10 ? 'E' : 'D'), [s.voice < 4 ? 'E' : 'D'], s.label); else if (s.plays) assert.ok(b.drums.length, s.label);
  }
}, ALL3);

both('it plays the hits at their ticks, a song in its order and tempo', (w, _def, m) => {
  const b = unit(w); b.give([...M.seqMessage(3, M.encodeSeq({ length: 192, period: 30, unit: 48, beats: 4, hits: [{ tick: 0, voice: 0, level: 3 }, { tick: 48, voice: 1, level: 1 }, { tick: 144, voice: 2, level: 2 }] }))], m.gap);
  b.give([...M.seqMessage(4, M.encodeSeq({ length: 192, period: 60, unit: 48, beats: 4, hits: [{ tick: 0, voice: 1, level: 3 }] }))], m.gap); b.give([...M.songMessage(7, M.encodeSong({ tempo: -6, steps: [3, 4, 3] }))], m.gap);
  b.ready(false); b.run(2000); 
  const chosen = () => !b.playing && (w === 'dmx' ? /SELECT SONG 7/ : /3f 07$/).test(b.text()); for (let i = 0; i < 9 && !chosen(); i++) { b.give([0xfc], 300); b.give([0xf3, 7], 600); }
  assert.ok(chosen(), b.text());
  const fire = { dmx: 0x325a, dx: 0x6844, dx3: 0x683d }[w], hits = [], out = b.out.bind(b); let period = 0; b.out = (p, v) => { if (p === 0x30) period = v + 1; out(p, v); };
  b.send([0xfa]); for (const end = b.cpu.cycles + 12 * b.clock; b.cpu.cycles < end;) { if (b.cpu.pc === fire && (b.cpu.d || b.cpu.e)) hits.push([b.cpu.cycles / b.tick, b.cpu.e, b.cpu.d, period]); b.step(); }
  const unitTicks = (hits[3][0] - hits[0][0]) / 192, h = hits.map(([t, e, d, p]) => [Math.round((t - hits[0][0]) / unitTicks), e, d, p]);
  for (const x of h) if (x[0] % 48 === 1) x[0]--; // one tick of its timer
  assert.deepEqual(h, [[0, 0x11, 0, 36], [48, 2, 0, 36], [144, 0x40, 0, 36], [192, 0x22, 0, 66], [384, 0x11, 0, 36], [432, 2, 0, 36], [528, 0x40, 0, 36]]);
  assert.equal(b.playing, false);
}, ALL3);
