// Simmons Portakit: the editor against the unit's own program 1.6 in the project's emulator (tools/simmons/portakit_board.mjs, with the ROM image in
// re/; both stay outside the repository, and without them this file skips). No unit was used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/simmons-portakit.js';
import * as F from '../js/devices/defs/simmons-portakit-format.js';
import * as P from '../js/devices/defs/simmons-portakit-params.js';
import * as Q from '../js/devices/defs/simmons-portakit-sequences.js';
import { demoSeq, IDENTITY } from '../js/devices/defs/simmons-portakit-sim.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const ROOT = new URL('../', process.env.PORTAKIT_TESTS ?? import.meta.url), ROM = new URL('re/drumrow/x2/portakit-1.6-orig.bin', ROOT), BOARD = new URL('tools/simmons/portakit_board.mjs', ROOT), here = existsSync(ROM) && existsSync(BOARD), skip = { skip: here ? false : 'no Portakit ROM or emulator here' };
const { Portakit } = here ? await import(BOARD.href) : {}, rom = here ? readFileSync(ROM) : null, object = (key) => def.objects.find((o) => o.key === key), hex = (a) => Buffer.from(a).toString('hex'), same = (a, b, what) => assert.equal(hex(a), hex(b), what);
let clean = null;
/** The memory after the unit's own reset, which a new battery starts. */
function fresh() {
  if (clean) return clean.slice(); const u = new Portakit(rom); u.run(4000); u.ram[0x5b2] = 0; const s = u.c.sfr; s[0x28] &= 0x7f; for (const v of [0x07, 0x35]) { s[1]++; u.c.iram[s[1]] = v; } u.c.pc = 0xc9a2; while (u.c.pc !== 0x3507) u.c.step(); clean = u.ram.slice(); return clean.slice();
}
const split = (o) => { const l = []; let c = []; for (const b of o) { if (b === 0xf0) c = []; c.push(b); if (b === 0xf7) l.push(Uint8Array.from(c)); } return l; };
/** The unit behind the client's calls: messages arrive at the speed of a MIDI cable. */
function unit({ sysex = true, ram = fresh() } = {}) {
  const u = new Portakit(rom, { ram }); u.run(4000); if (sysex) { u.key(0x8e); for (let i = 0; i < 8; i++) u.key(0x91); assert.match(u.screen(), /SysEx/); } u.take();
  const answer = (b, quiet = 500) => { u.midi(Array.from(b), 5); const o = []; for (let q = 0; q < quiet; q += 5) { u.run(5); const t = u.take(); if (t.length) { o.push(...t); q = 0; } } return split(o); };
  const client = {
    send: async (b, o) => { const at = b.length * 0.32; u.midi(Array.from(b), Math.max(0, (o?.gapAfter ?? 0) - at)); },
    request: async (b, { match, collect, complete }) => { const l = answer(b).map((raw) => ({ raw })); if (collect) { const got = l.filter((m) => collect(m, m.raw)); if (complete(got)) return { messages: got }; } else { const r = l.find((m) => match(m, m.raw)); if (r) return r; } throw new Error('no reply'); },
  };
  const g = { client, objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {} };
  return { u, g, answer, api: { g, ctx: { channel: 0, data: g.objectData }, client, confirm: async () => true, toast() {} }, put: (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) u.midi(x, def.gapAfter(x)); u.run(200); } };
}
/** The display without what blinks. */
const full = (u) => { let b = u.screen(); for (let i = 0; i < 6; i++) { u.run(130); b = [...u.screen()].map((c, k) => (c === ' ' ? b[k] : c)).join(''); } return b; };
const kitAt = (u, n) => u.ram.slice(0x191f + n * 208, 0x191f + (n + 1) * 208), songAt = (u, n) => u.ram.slice(0x41bf + n * 89, 0x41bf + (n + 1) * 89);
const wild = (o, seed) => { const d = o.init(); let s = seed; for (const p of o.params) { s = nextSeed(s); const l = p.options?.map(([v]) => v).filter((v) => v !== F.UNKNOWN), lo = p.min ?? 0, v = l ? l[(s >> 12) % l.length] : lo + ((s >> 12) % (p.max - lo + 1)); if (p.key !== 'events') writeShown(d, p, v, {}); } return d; };

test('Portakit OS: identity and the answers to each request', skip, () => {
  const { answer } = unit({ sysex: false }); assert.deepEqual(answer([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).map((m) => Array.from(m)), [IDENTITY]);
  for (const [type, n, size] of [[4, 0, 207], [4, 49, 207], [5, 19, 88], [6, 0, 24]]) { const l = answer(F.ask(type, n)); assert.equal(l.length, 1); const x = F.parse(l[0]); assert.deepEqual([x.type, x.n, x.data.length], [type, n, size]); assert.ok(def.recognise(l[0])); }
  assert.deepEqual(answer(F.ask(7, 3)).map((m) => F.parse(m).type), [8]); for (const bad of [[0xf0, 0x39, 0, 0x7f, 1, 4, 0, 0, 0xf7], [0xf0, 0x38, 0, 0x7f, 1, 9, 0, 0, 0xf7]]) assert.deepEqual(answer(bad), []);
});

test('Portakit OS: 50 kits, 20 songs and the trigger settings stored one after the other are all there, and come back', skip, async () => {
  const { u, put, api } = unit(), kit = object('kit'), song = object('song'), sys = object('system');
  const K = Array.from({ length: 50 }, (_x, i) => wild(kit, i + 1)), S = Array.from({ length: 20 }, (_x, i) => wild(song, i + 99)), T = wild(sys, 7);
  K.forEach((d, i) => put(kit.slots.store(0, i, api.ctx, d))); S.forEach((d, i) => put(song.slots.store(0, i, api.ctx, d))); put(sys.sendAll.build(T));
  K.forEach((d, i) => same(kitAt(u, i), F.tidyKit(d), `kit ${i}`)); S.forEach((d, i) => same(songAt(u, i), F.tidySong(d), `song ${i}`)); same(u.ram.slice(0x49af, 0x49c7), T);
  for (const i of [0, 21, 49]) assert.ok(await kit.slots.stored(api, 0, i, K[i])); assert.ok(await song.slots.stored(api, 0, 19, S[19])); same(await sys.fetch(api), T);
  const d = await kit.slots.fetch(api, 0, 3); assert.equal(d[207], F.UNKNOWN); u.ram[0x191f + 3 * 208 + 207] = 1; put(kit.slots.store(0, 3, api.ctx, d)); assert.equal(kitAt(u, 3)[207], 1, 'the value the unit does not send stays');
});

test('Portakit OS: off its SysEx page a store changes nothing, and the check says so', skip, async () => {
  const { u, put, api } = unit({ sysex: false }), was = u.ram.slice(0x191f, 0x49c9), kit = object('kit'), d = wild(kit, 5); put(kit.slots.store(0, 0, api.ctx, d)); same(u.ram.slice(0x191f, 0x49c9), was); assert.equal(await kit.slots.stored(api, 0, 0, d), false);
  Q.groove.patterns.put(api.g, 2, demoSeq()); await assert.rejects(Q.groove.batch.send(api), /SysEx page/); same(u.ram.slice(0x48b3, 0x49c9), was.slice(0x48b3 - 0x191f)); assert.equal(Q.pending(api).length, 1);
});

test('Portakit OS: every value of a kit shows on its display as in the editor', { ...skip, timeout: 600000 }, () => {
  // the pads of the working copy of the kit are written, and the page is drawn again
  const kit = object('kit'), WORK = 0x41a, base = kit.init(); let n = 0; for (let p = 0; p < 14; p++) for (const [k, v] of [['channel', 0], ['minimum', 1]]) base[F.at(k, p)] = v;
  const PAGES = { 0x80: [0x80, 0x93, 0x93], 0x81: [0x81, 0x93, 0x93], 0x82: [0x82, 0x93, 0x93], 0x83: [0x83, 0x93, 0x93, 0x93], 0x84: [0x84, 0x93, 0x93], 0x85: [0x85, 0x93, 0x93] };
  const open = (key) => { const x = unit({ sysex: false }).u; for (const k of PAGES[key]) x.key(k); x.key(0x92); return x; }, three = (v) => String(v).padStart(3, '0'), two = (v) => String(v).padStart(2, '0');
  const check = (key, field, mode, words) => {
    const u = open(key), pad = u.ram[0x415], q = kit.params.find((x) => x.key === `${field}${pad}`) ?? kit.params.find((x) => x.key === field), l = q.options ? q.options.filter(([v]) => v !== F.UNKNOWN) : Array.from({ length: q.max - q.min + 1 }, (_x, i) => [q.min + i, String(q.min + i)]);
    for (const [v, text] of l) { const d = Uint8Array.from(base); d.fill(mode, F.at('mode', 0), F.at('mode', 0) + 14); writeShown(d, q, v, {}); u.ram.set(d.subarray(12), WORK); u.key(0x93); u.key(0x90); const s = full(u).slice(17), w = words(v, text); assert.ok(s.includes(w), `${field} ${v}: "${s}", not "${w}"`); n++; }
  };
  const NOTE = (v) => (v < 24 ? `(${three(v)})` : `Note:${P.noteName(v).padEnd(4)}(${three(v)})`); // (an octave below 0 is one own sign on it)
  check(0x80, 'note', 0, NOTE); check(0x80, 'mode', 0, (v) => ['Note:', 'Echo:', 'Chord:', 'Seq:'][v]); check(0x80, 'chord', 2, (_v, t) => t.replace(' ', '')); check(0x80, 'sequence', 3, (_v, t) => `Seq:${t}`); check(0x80, 'repeats', 1, (v) => `RPT:${two(v)}`);
  check(0x80, 'transpose', 3, (v) => `T:${v < 0 ? '-' : '+'}${two(Math.abs(v))}`); check(0x81, 'duration', 0, (v) => `NOTE DUR:${three(v)}`); check(0x81, 'duration', 1, (v) => `RPT SPACING:${three(v)}`); check(0x81, 'once', 3, (v) => `SEQ DUR:${v ? 'Once' : 'Cont'}`);
  ['DYN NOTE DUR:', 'DYN DECAY:', 'DYN CHRD DUR:', 'DYN SEQUENCE:'].forEach((t, m) => check(0x82, 'dynamic', m, (v) => t + (v ? 'Yes' : 'No'))); check(0x83, 'curve', 0, (v) => `CURVE:${two(v + 1)}`); check(0x83, 'minimum', 0, (v) => `MIN:${two(v)}`);
  check(0x84, 'channel', 0, (v) => `MIDI CHANNEL :${two(v + 1)}`); check(0x85, 'program', 0, (v) => `MIDI PROGRAM:${three(v + 1)}`);
  // the effect pad and the tempo of a kit in the memory
  for (const [key, field, i, l] of [[0x86, 'effect', 9, P.EFFECTS.map(([v]) => v)], [0x87, 'tempo', 11, [0, 80, 200, 201]]]) for (const v of l) {
    const d = Uint8Array.from(base), ram = fresh(); d[i] = v; ram.set(d, 0x191f); const { u } = unit({ sysex: false, ram }); u.key(key); const s = full(u);
    const w = field === 'effect' ? ['PB Up', 'PB Down', 'A Touch', 'Cntr', 'Gt Damp', 'Off'][v] : v > 200 ? 'No' : three(v + 40); assert.ok(s.includes(w), `${field} ${v}: ${s}`); n++;
  }
  assert.equal(n, 10 + 128 + 4 + 4 + 12 + 16 + 49 + 256 + 256 + 2 + 8 + 10 + 100 + 16 + 128);
});

test('Portakit OS: a hit on a pad plays what the editor says of its values', skip, () => {
  const hit = (set, level, ms = 1200) => {
    const ram = fresh(), d = object('kit').init(); for (const [k, v] of Object.entries(set)) d[F.at(k, 3)] = v; ram.set(d, 0x191f); const q = F.collect(F.seqMessages(0, demoSeq())).seqs.get(0), size = q.length - F.HEAD; ram.set(q.subarray(0, F.HEAD), 0x48b3); ram.set(q.subarray(F.HEAD), 0x5000); ram.set([0x50 + (size >> 8), size & 255], 0x49c7);
    const { u } = unit({ sysex: false, ram }), out = []; let run = []; u.pads.set(0x6a, level); for (let t = 0; t < ms; t++) { if (t === 5) u.pads.delete(0x6a); u.run(1); for (const b of u.take()) { if (b & 0x80) run = [b]; else run.push(b); if (run.length === 3) out.push({ t, note: run[1], vel: run[0] >> 4 === 8 ? 0 : run[2] }); } } return out;
  };
  const on = (l) => l.filter((x) => x.vel), len = (l) => l.find((x) => !x.vel).t - l[0].t, near = (a, b) => assert.ok(Math.abs(a - b) < 8, `${a}, not ${b}`); // 120 BPM: 1/48 of a quarter note is 10.4 ms
  near(len(hit({ duration: 48 }, 150)), 500); assert.ok(len(hit({ duration: 48, dynamic: 1 }, 90)) < len(hit({ duration: 48, dynamic: 1 }, 220)));
  // (program 1.6 plays its two seventh chords with the third of the other one)
  [[0, 4, 7, 12], [0, 3, 7, 12], [0, 3, 7, 11], [0, 4, 7, 11]].forEach((want, chord) => assert.deepEqual(on(hit({ mode: 2, chord }, 150)).map((x) => x.note - 36), want));
  const echo = on(hit({ mode: 1, duration: 24, repeats: 4 }, 150, 2000)); assert.deepEqual(echo.map((x) => x.note), [36, 36, 36, 36, 36]); near(echo[1].t - echo[0].t, 250); const soft = on(hit({ mode: 1, duration: 24, repeats: 4, dynamic: 1 }, 150)).map((x) => x.vel); assert.ok(soft[0] > soft[1] && soft[1] > soft[2]);
  assert.deepEqual(on(hit({ mode: 3, once: 1, transpose: 253 }, 150)).slice(0, 2).map((x) => x.note).sort((a, b) => a - b), [33, 39]); const v = (level) => on(hit({ mode: 3, once: 1, dynamic: 1 }, level, 300))[0].vel; assert.ok(v(80) < v(230));
});

test('Portakit OS: a song steps through its events as set here', skip, () => {
  const song = object('song'), d = song.init(), put = (k, v) => writeShown(d, song.params.find((p) => p.key === k), v, {}), ram = fresh(); song.setName(d, 'Songtest'); put('events', 5);
  [[4, 2, 0x80], [9, 0, 5], [-1, 1, 127], [49, 3, 0]].forEach(([kit, command, select], e) => { put(`kit${e}`, kit); put(`command${e}`, command); put(`select${e}`, select); }); ram.set(d, 0x41bf);
  const { u } = unit({ sysex: false, ram }); u.key(0x88); u.key(0x93); u.take(); const seen = [];
  for (let e = 0; e < 4; e++) { u.key(0x92); const o = u.take().filter((b, i, l) => b >= 0xf0 ? b !== 0xf8 && b !== 0xfe : l[i - 1] === 0xf3); seen.push([full(u).slice(17, 23).trim(), hex(o)]); }
  assert.deepEqual(seen, [['01:K05', 'fa'], ['02:K10', 'f305fb'], ['03:', 'f37ffc'], ['04:K50', 'f300']].map(([t, o], i) => [i === 2 ? seen[2][0] : t, o])); assert.match(seen[2][0], /^03:[^K]/);
});

test('Portakit OS: replacing sequences leaves every other one whole, wherever they lie', { ...skip, timeout: 600000 }, async () => {
  let seed = 11; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 12) % n; };
  const make = (max) => { const h = F.initSeq(), l = []; F.setName(h, `S${rnd(999)}`); h[F.Q.bars] = 1 + rnd(20); h[F.Q.tempo] = rnd(200); for (let i = rnd(max); i > 0; i--) { const tick = rnd(F.ticksOf(h) - 20), c = rnd(16), a = rnd(128); l.push({ tick, bytes: [0x90 | c, a, 1 + rnd(127)] }, { tick: tick + 6, bytes: [0x80 | c, a, 0] }); } return F.encodeEvents(h, l); };
  for (let round = 0; round < 3; round++) {
    const { u, g, api } = unit(), all = Array.from({ length: 12 }, () => (rnd(5) ? make(300) : F.initSeq())), word = (o) => u.ram[o] * 256 + u.ram[o + 1], first = new Map(all.map((d, i) => [i, d]).sort(() => rnd(3) - 1));
    for (const [i, d] of first) if (d.length > F.HEAD) for (const m of F.seqMessages(i, d)) u.midi(m, 700); // in any order, as recorded on the unit
    for (let k = 0; k < 2; k++) { const i = rnd(12); all[i] = k ? F.initSeq() : make(500); Q.groove.patterns.put(g, i, all[i]); }
    assert.deepEqual(await Q.groove.batch.send(api), []); u.run(300);
    all.forEach((d, i) => { const at = 0x48b3 + 21 * i; same(u.ram.slice(word(at + 13), word(at + 17)), d.slice(F.HEAD), `round ${round}, sequence ${i}`); if (d.length > F.HEAD) same(u.ram.slice(at, at + 13), d.slice(0, 13)); });
  }
});

test('Portakit OS: it plays a stored sequence as the editor made it', skip, async () => {
  const { u, api } = unit(), h = F.initSeq(); h[F.Q.bars] = 1; const p = Q.toModel(h); p.events = [[0, 36], [96, 38], [224, 42], [352, 46]].map(([tick, note]) => ({ part: 'c9', tick, note, vel: 90, gate: 10 }));
  Q.groove.patterns.put(api.g, 0, Q.fromModel(p, h)); assert.deepEqual(await Q.groove.batch.send(api), []);
  u.key(0x8c); u.key(0x8c); assert.match(full(u), /SEQ:01/); u.take(); u.keys.add(0x96); const on = []; for (let t = 0; t < 2600; t++) { u.run(1); if (t === 300) u.keys.delete(0x96); const o = u.take(); o.forEach((b, i) => { if (b === 0x99 && o[i + 2] !== 0) on.push([t, o[i + 1]]); }); }
  assert.deepEqual(on.map((x) => x[1]).filter((x) => x), [36, 38, 42, 46]); const T = on.map(([t]) => (t - on[0][0]) / (60000 / 120 / 96)); [0, 96, 224, 352].forEach((v, i) => assert.ok(Math.abs(T[i] - v) < 3, `${T}`)); // 120 BPM; a tick is 5.2 ms
});
void readParam;
