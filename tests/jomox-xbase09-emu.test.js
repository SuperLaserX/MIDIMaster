// JoMoX XBase09 against its own OS 2.09, run in an emulator (tools/jomox/xbase09.mjs): the dump, a memory sent back, the
// controllers, notes and program changes, the display's texts, patterns and songs as it plays them, the simulator.
// Skipped where the OS image and a started-up memory are not there (re/jomox).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/jomox-xbase09.js';
import * as M from '../js/devices/defs/jomox-xbase09-memory.js';
import * as G from '../js/devices/defs/jomox-xbase09-groove.js';
import { PATTERN_PARAMS, SETTINGS, KIT_PARAMS } from '../js/devices/defs/jomox-xbase09-params.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { flattenSong } from '../js/devices/generic/groove/model.js';

const RAM = new URL('../re/jomox/xbase09/factory-ram.bin', import.meta.url);
const emu = await import('../tools/jomox/xbase09.mjs').catch(() => null);
const skip = !emu?.haveImage() || !existsSync(RAM);
const factory = skip ? null : new Uint8Array(readFileSync(RAM));
const { S, STEP, TRIG, ACCENT } = M, T = def._test;
const start = (ram = factory) => new emu.XBase09({ ram }).boot();
const mode = (u, ups) => { u.press('step10', { hold: ['shift'] }); for (let i = 0; i < ups; i++) u.press('up'); return u; };
const LD = 2, DMP = 3;
const dump = (u) => { u.takeTx(); mode(u, DMP); assert.equal(u.text, 'dMP'); u.press('enter'); u.run(21500); u.idle(); const tx = u.takeTx(); return Uint8Array.from(tx.slice(tx.indexOf(0xf0))); };
const load = (u, bytes) => { mode(u, LD); assert.equal(u.text, ' Ld'); u.press('enter'); u.midi([...bytes]); return u; };
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const text = (p, d) => { const v = readParam(d, p); return p.options?.find(([x]) => x === v)?.[1] ?? formatParam(p, v, d); };
const pat = (key) => PATTERN_PARAMS.find((p) => p.key === key);
const EDIT = 0x70;

test('XBase09 emulated: its dump is read, and a memory sent back is stored but for the settings', { skip }, () => {
  const u = start(), raw = dump(u);
  assert.ok(M.isDump(raw)); assert.equal(raw.length, 65510);
  const d = M.memoryOf(raw); eq(d.slice(0, -1), u.ram.slice(0, M.MEMORY - 1)); eq(M.dumpOf(d), raw);
  // the checksum as the unit makes it; it sends the last byte as 0
  eq(M.sealed(Uint8Array.from(d)), u.ram.slice(0, M.MEMORY)); assert.equal(d.at(-1), 0);
  // every part changed, and settings of another unit
  const next = Uint8Array.from(d); for (let i = 0; i < M.SYSTEM; i += 97) next[i] ^= 0x35;
  next.set([2, 5, 9, 9, 1, 99], M.SYSTEM); M.sealed(next);
  const v = start(); const own = v.ram.slice(M.SYSTEM, M.SYSTEM + 6);
  const before = v.ram; v.midi([...M.dumpOf(next).subarray(0, 400), 0xf7]); eq(v.ram, before, 'nothing is taken before Ld');
  load(v, M.dumpOf(next)); assert.equal(v.cpu.lost ?? 0, 0); assert.equal(v.text, 'P01');
  assert.deepEqual(M.differences(next, v.ram), [], 'all patterns, songs and kits');
  assert.equal(v.ram[M.SYSTEM + 1], own[1], 'its channel stays'); assert.equal(v.ram[M.SYSTEM + 5], own[5], 'its tempo stays');
  assert.deepEqual(M.differences(next, M.memoryOf(dump(v))), [], 'read back: the same');
});

test('XBase09 emulated: the kit controllers, notes and program changes', { skip }, () => {
  const u = start(); u.press('perf');
  const kit = Uint8Array.from({ length: 21 }, (_, i) => 20 + i * 11);
  for (const m of KIT_PARAMS.map((p) => p.send(readParam(kit, p), { channel: 0 }))) u.midi(m);
  for (let i = 0; i < 17; i++) assert.equal(u.reg(0, EDIT + i), kit[i] & 0xfe, `kit byte ${i}`);
  // Store Kit keeps those bytes where the editor reads them
  u.press('step8', { hold: ['shift'] }); const name = u.text; u.press('enter'); u.run(200);
  const at = [...Array(100).keys()].find((i) => M.AREAS.kits.name(i) === name) ?? 0;
  eq(M.partFrom(u.ram, 'kits', at).slice(0, 17), kit.slice(0, 17).map((v) => v & 0xfe), `stored into ${name}`);
  u.midi([0xb1, 100, 5]); assert.equal(u.reg(0, EDIT), kit[0] & 0xfe, 'another channel is not heard');
  const v = start(); for (const [n, p] of [[1, 'P01'], [2, 'P02'], [63, 'P63'], [100, 'P63'], [0, 'P01']]) { v.midi([0xc0, n]); assert.equal(v.reg(0, 0x9e) + 1, Number(p.slice(1)), `program change ${n}`); }
  // each note of the grid sets off its drum with its sample
  const w = start(); w.press('perf');
  for (const [note, label, trig, sample] of G.ROWS) {
    w.reg(0, 0x88, 0); w.cpu.midi([0x90, note, 100]); let got = 0;
    for (let i = 0; i < 30000 && !(got = w.reg(0, 0x88)); i++) w.cpu.step();
    w.run(5); assert.equal(got & 0xf0, trig, label); if (sample !== undefined) assert.equal(w.reg(0, 0x81) & 7, sample, `${label}: its sample`);
  }
});

test('XBase09 emulated: the texts of the LFO and Track pages, and where ENTER stores them', { skip }, () => {
  const mem = M.initMemory(), p = M.initPattern(); for (let k = 0; k < 16; k++) { p[k * STEP + S.trig] = k % 4 ? 0 : 0xc0; p[k * STEP + S.track] = 0x80 | k; } mem.set(p, 0);
  const page = (step, turns, ...hold) => {
    const u = start(mem); u.press('patt'); if (!hold.length) u.press('start'); u.press(`step${step}`, { hold: ['shift'] });
    if (hold.length) { u.press('write', { hold }); u.press('start'); }
    const seen = {}; for (const [k, v, key] of turns) { u.turn(k, v, 200); if (key) seen[key] = u.text; }
    u.run(2300); if (hold.length) { seen.note = u.text; u.run(2100); u.press('stop'); } u.press('enter'); u.run(500);
    return [seen, u.ram.slice(0, M.PATTERN)];
  };
  // numbers are shown whole: the half step the unit keeps is the editor's ".5"
  const shown = (key, d) => { const p0 = pat(key), t = text(p0, d); return /amount|freq/.test(key) ? t.replace('.5', '').padStart(3, '0') : t; };
  const lfo = (n, at) => [['wave', at], ['target', at + 1], ['amount', at + 2], ['freq', at + 3], ['sync', at + 4]].map(([k, knob]) => [knob, `lfo${n}.${k}`]);
  for (const v of [20, 90, 160, 250]) {
    const [seen, d] = page(15, [...lfo(1, 0), ...lfo(2, 8)].map(([k, key]) => [k, v, key]));
    for (const [key, t] of Object.entries(seen)) assert.equal(shown(key, d), t.trim(), `${key} at ${v}`);
    const [ch, e] = page(16, [[2, v, 't0.ch'], [3, v, 't0.len'], [10, v, 't1.ch'], [11, v, 't1.len'], [15, v, 't2.ch'], [16, v, 't2.len']]);
    for (const [key, t] of Object.entries(ch)) assert.equal(text(pat(key), e), t, `${key} at ${v}`);
  }
  // (the Note knob at its very end stores the C above and shows its own octave: left out)
  for (const [octave, note] of [[20, 20], [90, 90], [160, 200], [250, 130], [120, 235]]) {
    const [seen, d] = page(16, [[1, octave], [0, note]], 'bd');
    for (const k of [1, 7, 16]) assert.equal(text(pat(`t0.note${k}`), d), seen.note, 'the note as the display spells it');
  }
});

test('XBase09 emulated: the settings are shown as the display has them', { skip }, () => {
  const u = start(), sys = () => u.ram.slice(M.SYSTEM, M.SYSTEM + 6), show = (key) => text(SETTINGS.find((p) => p.key === key), sys());
  const fn = (n) => u.press(`step${n}`, { hold: ['shift'] });
  fn(9); for (let i = 0; i < 4; i++) u.press('up'); const ch = u.text; u.press('enter'); u.run(100); assert.equal(show('channel'), ch); assert.equal(ch, 'C05');
  for (const [n, key] of [[11, 'clock'], [12, 'metro']]) for (let i = 0; i < 2; i++) { fn(n); u.press('up'); const t = u.text; u.press('enter'); u.run(100); assert.equal(show(key), t.trim(), key); }
  mode(u, 1); assert.equal(u.text, 'SM2'); u.press('enter'); u.run(100); assert.equal(show('mode'), 'SM2');
  mode(u, 0); u.press('enter'); u.run(100);
  // 7 and 63 are the pattern and tempo of the demo
  const v = start(); v.press('perf'); assert.equal(text(SETTINGS.find((p) => p.key === 'kit'), v.ram.slice(M.SYSTEM, M.SYSTEM + 6)), v.text);
});

/** Everything sent while it plays: [ms since Start, status, a, b]. */
function played(mem, { ms = 2500, song = 0, press = [song ? 'song' : 'patt'], pattern = 0 } = {}) {
  const u = start(M.sealed(mem)); press.forEach((k) => u.press(k));
  if (pattern) u.midi([0xc0, pattern + 1]);
  u.takeTx(); u.press('start'); u.run(ms);
  const out = []; let st = 0, d = [];
  u.tx.forEach((b, i) => {
    const t = u.txAt[i] / emu.CYCLES_MS;
    if (b >= 0xf8) { if (b === 0xfa) out.push([t, b]); return; }
    if (b & 0x80) { st = b; d = []; return; }
    d.push(b); if (d.length === ((st & 0xf0) === 0xc0 ? 1 : 2)) { out.push([t, st, ...d]); d = []; }
  });
  const t0 = out.find((x) => x[1] === 0xfa)[0];
  return out.filter((x) => (x[1] & 0xf0) === 0x90 && x[3]).map(([t, s, n, v]) => [t - t0, s & 15, n, v]);
}
const track = (d, k, t, note, acc = 0) => { d[k * STEP + S.track + t] = 0x80 | (acc ? 0x40 : 0) | note; };

test('XBase09 emulated: patterns play as the editor draws them: scales, two places, long ones, tracks', { skip }, () => {
  const run = (places, i, passes = 1) => {
    const mem = M.initMemory(); for (const [n, d] of places) mem.set(d, M.AREAS.patterns.at(n));
    const at = (n) => M.partFrom(mem, 'patterns', n), m = G.patternModel(at, i, 120), tick = 60000 / 120 / M.TICKS;
    // the unit's notes: drums on its own channel, the tracks on theirs
    const want = []; for (let p = 0; p < passes; p++) for (const e of m.events) want.push([Math.round((e.tick + p * m.length) * tick), e.part === 'D' ? 0 : m.parts.find((x) => x.key === e.part).channel, e.note]);
    const end = passes * m.length * tick, got = played(mem, { ms: end + 100, pattern: i }).filter((x) => x[0] < end - 10);
    const key = (x) => `${x[1]}:${x[2]}`;
    const sort = (l) => l.sort((a, b) => a[0] - b[0] || key(a).localeCompare(key(b)));
    // the notes of a step leave one after another: compare by step
    const T = M.SCALES[m.scale].ticks * tick, by = (l) => { const s = {}; for (const x of l) (s[Math.round(x[0] / T)] ??= []).push(key(x)); return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.sort()])); };
    assert.ok(want.length > 4); assert.deepEqual(by(sort(got)), by(sort(want)));
  };
  const hits = (d, list) => { for (const [k, trig, sample] of list) { d[k * STEP + S.trig] |= trig; if (sample !== undefined) d[k * STEP + S.sample] = sample; } return d; };
  const base = () => hits(M.initPattern(), [[0, TRIG.bd], [4, TRIG.sd], [5, TRIG.ch, 1], [6, TRIG.oh, 1], [9, TRIG.ch, 2], [10, TRIG.oh, 3], [12, TRIG.oh, 7], [15, TRIG.ch, 0]]);
  const one = base(); track(one, 0, 0, 24); track(one, 1, 0, 24); track(one, 2, 0, 26, 1); track(one, 3, 1, 1); track(one, 15, 2, 48);
  run([[0, one]], 0, 2);
  const short = base(); short[M.P.last] = 7; run([[2, short]], 2, 2);
  for (const scale of [1, 2, 3]) {
    const st = M.stateOf({}); st.copy = M.initMemory();
    M.keep(st, 'patterns', 4, M.withScale(base(), scale)); M.keep(st, 'patterns', 5, Uint8Array.from(M.itemAt(st, 'patterns', 5), (v, i) => (i === 3 * STEP + S.trig ? TRIG.sd : v)));
    run([[4, M.itemAt(st, 'patterns', 4)], [5, M.itemAt(st, 'patterns', 5)]], 4, 2);
  }
  // 40 steps from the 15th place of a bank: on in the 16th, then the first
  const long = base(); long[M.P.last] = 40; const a = hits(M.initPattern(), [[1, TRIG.sd]]), b = hits(M.initPattern(), [[2, TRIG.bd]]);
  run([[14, long], [15, a], [0, b]], 14);
  // legato: a note that goes on is not started again
  const leg = base(); leg[M.P.tracks[0]] &= 0x7f; for (const k of [0, 1, 2, 3]) track(leg, k, 0, 20); track(leg, 4, 0, 21);
  run([[0, leg]], 0);
});

test('XBase09 emulated: a step\'s shuffle comes as many 1/192 of a bar later or earlier as shown (the lowest one less)', { skip }, () => {
  const mem = M.initMemory(), p = M.initPattern(), at = { 4: 6, 6: -5, 8: 3, 12: -6 };
  for (const [k, v] of Object.entries(at)) { p[k * STEP + S.trig] = TRIG.bd; writeParam(p, pat(`shu${Number(k) + 1}`), v); }
  mem.set(p, 0);
  const got = played(mem, { ms: 2000 }); assert.equal(got.length, 4);
  const want = Object.entries(at).map(([k, v]) => (k * 12 + Math.max(-5, v)) * 500 / 48).sort((x, y) => x - y);
  got.forEach((x, i) => assert.ok(Math.abs(x[0] - want[i]) < 6, `${x[0]} for ${want[i]}`));
});

test('XBase09 emulated: a song plays its patterns as often as set', { skip }, () => {
  const mem = M.initMemory(), one = M.initPattern(), two = M.initPattern();
  one[M.P.last] = 4; one[S.trig] = TRIG.bd; two[M.P.last] = 6; two[S.trig] = TRIG.sd; two[3 * STEP + S.trig] = TRIG.ch;
  mem.set(one, M.AREAS.patterns.at(3)); mem.set(two, M.AREAS.patterns.at(20));
  const steps = [{ pattern: 3, repeats: 3 }, { pattern: 20, repeats: 2 }, { pattern: 3, repeats: 1 }];
  mem.set(M.encodeSong(steps), M.SONG_AREA);
  const flat = flattenSong({ steps }, (n) => G.patternModel((i) => M.partFrom(mem, 'patterns', i), n, 120));
  const want = flat.pattern.events.map((e) => e.note), got = played(mem, { ms: 28 * 125 - 20, song: 1 });
  assert.deepEqual(got.map((x) => x[2]), want);
});

test('XBase09 emulated: Start from the editor plays the pattern shown, with Clock select on Mid', { skip }, () => {
  const mem = M.initMemory(), p = M.initPattern(); p[S.trig] = TRIG.sd; p[4 * STEP + S.trig] = TRIG.bd; mem.set(p, M.AREAS.patterns.at(6)); mem[M.SYSTEM] = 1 | 8;
  const u = start(M.sealed(mem)); u.press('patt'); u.takeTx();
  const ctx = { channel: 0, loaded: new Set() }; const st = M.stateOf(ctx); st.place.patterns = 6;
  for (const m of def.groove.transport.start(ctx)) u.midi([...m]);
  for (let i = 0; i < 30; i++) { u.cpu.midi([0xf8]); u.run(20); }
  const tx = u.takeTx(), notes = tx.map((b, i) => (b === 0x90 ? tx[i + 1] : null)).filter((x) => x !== null);
  assert.equal(u.reg(0, 0x9e), 6); assert.ok(notes.includes(40), String(notes)); assert.ok(tx.join().includes('36,'), 'the hit a beat later');
  for (const m of def.groove.transport.stop(ctx)) u.midi([...m]);
  u.takeTx(); for (let i = 0; i < 30; i++) { u.cpu.midi([0xf8]); u.run(20); } assert.ok(!u.takeTx().includes(36), 'stopped');
});

test('XBase09 emulated: all factory patterns and songs survive the editor\'s models', { skip }, () => {
  const at = (i) => M.partFrom(factory, 'patterns', i);
  for (let i = 0; i < M.PATTERNS; i++) {
    const r = G.patternBytes(G.patternModel(at, i), at, i); assert.equal(r.dropped + r.moved + r.foreign, 0);
    for (const [n, d] of r.places) eq(G.patternModel((x) => r.places.get(x) ?? at(x), i).events.map((e) => [e.tick, e.note, e.vel].join()), G.patternModel(at, i).events.map((e) => [e.tick, e.note, e.vel].join()), `P${i + 1} ${n} ${d.length}`);
  }
  for (let i = 0; i < M.SONGS; i++) { const b = M.partFrom(factory, 'songs', i); eq(M.encodeSong(M.decodeSong(b), b), b); }
  assert.ok(T.libraryItems([M.dumpOf(factory)]).length > 10);
});

test('XBase09 emulated: a pattern\'s steps, length, scale, shuffle and hi-hat samples as set on its panel', { skip }, () => {
  const mem = M.initMemory(), p = M.initPattern(); for (let k = 0; k < 16; k++) p[k * STEP + S.trig] = 0xe0; mem.set(p, 0);
  // the knobs turned while Track Record runs: every step gets them
  const knobs = PATTERN_PARAMS.filter((q) => q.section === 'sounds' && /^Step 9 /.test(q.label));
  for (const [key, from, to] of [['bd', 0, 8], ['sd', 8, 13], ['ch', 13, 17]]) {
    const u = start(mem); for (let i = 0; i < 17; i++) u.knobs[i] = p[i]; u.run(300);
    u.press('patt'); u.press('write', { hold: [key] }); u.press('start');
    for (let k = from; k < to; k++) u.turn(k, 37 + k * 11, 300);
    u.run(4300); u.press('stop'); u.press('enter'); u.run(500);
    // (the knobs add to what is stored, so a little off)
    knobs.slice(from, to).forEach((q, i) => assert.ok(Math.abs(readParam(u.ram, q) - (37 + (from + i) * 11)) <= 5, q.label));
  }
  const k = start(mem); k.press('perf');
  for (let i = 0; i < 17; i++) { k.turn(i, 20 + i, 300); k.turn(i, 70 + 9 * i, 600); assert.equal(Number(k.text), k.reg(0, EDIT + i) >> 1, `${KIT_PARAMS[i].label} on the display`); }
  const fn = (n, ups, step) => { const u = start(mem); u.press('patt'); u.press('write'); if (n > 12) u.press('ch'); u.press(`step${n}`, { hold: ['shift'] }); for (let i = 0; i < ups; i++) u.press('up'); const t = u.text.trim(); if (step) u.press(`step${step}`); u.press('enter'); u.run(300); return [t, u.ram.slice(0, M.PATTERN)]; };
  for (const ups of [1, 2, 3]) {
    const d = fn(4, ups)[1], mine = Uint8Array.from(p); writeParam(mine, pat('scale'), ups); mine[23] = d[23]; // (the tempo, which it never reads)
    eq(mine, d, `Scale ${M.SCALES[ups].label}`);
    const [t, e] = fn(5, ups); assert.equal(text(pat('last'), e), t);
    const [shift, f] = fn(6, ups, 3); assert.equal(text(pat('shu3'), f), shift);
  }
  for (const ups of [0, 1, 2, 3, 4]) { const [t, d] = fn(13, ups, 3); assert.equal(text(pat('smp3'), d), t); }
  assert.equal(text(pat('smp3'), fn(14, 0, 3)[1]), 'HH rEV');
});
