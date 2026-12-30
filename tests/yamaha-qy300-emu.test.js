// Yamaha QY300: the editor's messages against the unit's own operating system 1.10 in the project's H8/500 emulator
// (tools/yamaha/qy300_emu.mjs). Skipped without the firmware image (re/yamaha/qy/img). Emulator only, no hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, * as D from '../js/devices/defs/yamaha-qy300.js';
import * as S from '../js/devices/defs/yamaha-qy300-song.js';
import { meterOf } from '../js/devices/defs/yamaha-qy700-files.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const TOOL = new URL('../tools/yamaha/qy300_emu.mjs', import.meta.url);
const T = existsSync(TOOL) ? await import(TOOL.href) : null, HERE = !!T?.haveRom();
const opt = { skip: HERE ? false : 'no firmware image', timeout: 300000 };
const { F, at } = D;
const PLAY = 8, PART = 0x344b4, CTL = 0x3491c;

let booted = null;
/** A unit as delivered, on its Song page: the three keys of its factory settings held at power on (in the emulator only). */
function unit() {
  const m = new T.Qy300();
  if (!booted) { m.panel = [40, 41, 42]; m.ms(3000); m.panel = []; m.ms(40000); booted = m.keep(); } else m.back(booted);
  return m;
}
const line = (m, y = 0) => m.lcd.text(40, 8).join('\n').split('\n')[y].replace(/~/g, ' ').trim();
/** Send messages at the speed of the cable, with the definition's pauses. */
function send(m, msgs) {
  for (const x of msgs) { assert.equal(def.neverSend(x), null); m.rx.push(...x); while (m.rx.length) m.ms(5); if (def.gapAfter(x)) m.ms(def.gapAfter(x)); }
  m.ms(400);
}
const key = (m, k) => { m.panel = [k]; m.ms(260); m.panel = []; m.ms(600); };
const rnd = ((seed) => (n) => { seed = nextSeed(seed); return Math.floor(seed / 65536) % n; })(7);
/** What the unit's tone generator holds, as page data. */
function state(m) {
  const d = new Uint8Array(D.init().length), r = m.ram;
  for (let i = 0; i < 16; i++) {
    const p = PART + i * 8, o = at(i), v = r[p + 3];
    d.set([i === 9 ? D.KITS[v - 0x80]?.[0] ?? 255 : v, r[CTL + 14 * i + 11], r[CTL + 14 * i + 12], r[p + 5], r[p + 7], r[p + 6], r[p + 2], ((r[p] & 15) << 4 | (r[p + 1] & 15)) - 28], o);
  }
  d[128] = r[0x3c114]; d[129] = r[0x3db5a];
  return d;
}
const same = (m, d, why) => { const s = state(m); assert.deepEqual(D.PARAMS.flatMap((p) => (readParam(s, p) === readParam(d, p) ? [] : [[p.key, readParam(s, p), readParam(d, p)]])), [], why); };
const random = () => { const d = D.init(); for (const p of D.PARAMS) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };

test('start values, every voice and kit, every value of one channel', opt, () => {
  const m = unit(), d = D.init(); same(m, d, 'an empty song');
  for (const [k, ch] of [['voice1', 0], ['voice10', 9], ['pan1', 0], ['reverb1', 0], ['bend1', 0], ['coarse1', 0], ['fine1', 0], ['volume1', 0], ['tune'], ['master']]) {
    const p = D.PARAMS.find((x) => x.key === k), values = p.options ? p.options.map((x) => x[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
    for (const v of values) { writeParam(d, p, v); m.rx.push(...D.paramMsgs(p, d).flat()); m.ms(150); assert.equal(readParam(state(m), p), v, `${k} ${v} ${ch ?? ''}`); }
  }
  send(m, [D.GM_ON]); const e = D.init(); e[129] = d[129]; same(m, e, 'GM on: all but the master tune');
});

test('Send to QY300: random pages, the demo unit does the same, the song keeps them', opt, () => {
  const m = unit(), sim = D.simulate();
  let d;
  for (let n = 0; n < 12; n++) { d = random(); const msgs = def.objects[0].sendAll.build(d, {}); send(m, msgs); same(m, d, `page ${n}`); for (const x of msgs) sim.handle(x); assert.deepEqual(Array.from(sim.state.data), Array.from(d)); }
  for (let n = 0; n < 150; n++) { const p = D.PARAMS[rnd(D.PARAMS.length)], x = random(); writeParam(d, p, readParam(x, p)); send(m, def.objects[0].sendParam(p, 0, d, {})); }
  same(m, d, 'single changes');
  send(m, [[0xf3, 1]]); m.ms(600); const other = D.init(); other[129] = d[129]; same(m, other, 'song 2 is as it was, with full master volume');
  send(m, [[0xf3, 0]]); m.ms(600); d[128] = 127; for (let i = 0; i < 16; i++) d[at(i, F.expression)] = 127; same(m, d, 'song 1 kept the page, but for expression and master volume');
});

// ------------------------------------------------------------------ songs
const song = (notes, over = {}) => {
  const s = { ...S.newSong(), name: 'Test 1', tempo: 240, ...over };
  s.tracks = Array.from({ length: 4 }, (_, t) => {
    let tick = 0; const events = [{ tick: 0, program: 10 + t }, { tick: 0, ctl: 7, value: 90 + t }, { tick: 0, bend: 100 * t }];
    for (let i = 0; i < notes; i++) { events.push({ tick, note: 36 + rnd(60), vel: 1 + rnd(127), gate: [40, 60, 120, 240, 480][rnd(5)] }); tick += [30, 60, 120, 240, 480, 1920][rnd(6)]; }
    return { events, length: tick + 480 };
  });
  return s;
};
/** Play from the start: { clocks, messages: [[clock, [status, ...]]] } until the unit stops. */
function play(m, ms) {
  m.out = []; m.panel = [PLAY]; const log = []; let clock = -1, st = 0, buf = [];
  for (let t = 0; t < ms; t += 5) {
    if (t > 260) m.panel = [];
    m.ms(5);
    for (const x of m.out) {
      if (x === 0xf8) { clock++; continue; }
      if (x === 0xfa) { clock = Math.min(clock, 0); continue; }
      if (x === 0xfc) return { clock, log };
      if (x > 0xf8) continue;
      if (x & 0x80) { st = x; buf = []; continue; }
      buf.push(x); if (st < 0xf0 && buf.length === ((st & 0xf0) === 0xc0 || (st & 0xf0) === 0xd0 ? 1 : 2)) { log.push([clock, [st, ...buf]]); buf = []; }
    }
    m.out = [];
  }
  return { clock, log };
}

test('a song arrives, plays note for note, and only on the Song page into an empty song', opt, () => {
  for (const n of [1, 60, 500]) {
    const m = unit(), s = song(n, { meters: [{ measure: 0, meter: 0x14 }, { measure: 2, meter: 0x1c }] }), msgs = S.songMessages(s);
    send(m, msgs); m.ms(2500);
    assert.match(line(m), /^01 Test 1 .*240\.0$/); assert.match(line(m, 1), /3\/4$/); assert.deepEqual(state(m)[128], 127);
    const end = Math.max(...s.tracks.map((t) => t.length)), r = play(m, (end / 480) * 260 + 5000);
    const notes = r.log.filter(([, x]) => (x[0] & 0xf0) === 0x90 && x[2]);
    for (const [ch, t] of s.tracks.entries()) for (const e of t.events.filter((x) => x.note)) {
      const k = notes.findIndex(([c, x]) => x[0] === (0x90 | ch) && x[1] === e.note && x[2] === e.vel && Math.abs(c - e.tick / 20) <= 2);
      assert.ok(k >= 0, `track ${ch + 1}, step ${e.tick}, note ${e.note}`); notes.splice(k, 1);
    }
    let last = 0; for (let k = 0; last < end; k++) last += k < 2 ? 1440 : 1920; // it stops at the end of the measure
    assert.equal(notes.length, 0); assert.ok(Math.abs(r.clock - last / 20) <= 2, `ends at ${last / 20}, not ${r.clock}`);
    for (let t = 0; t < 4; t++) { assert.ok(r.log.some(([, x]) => x[0] === (0xc0 | t) && x[1] === 10 + t)); assert.ok(r.log.some(([, x]) => x[0] === (0xb0 | t) && x[1] === 7 && x[2] === 90 + t)); }
    if (n > 1) continue;
    send(m, msgs); assert.match(line(m, 3), /Data Exists/);
    const w = unit(); key(w, 65); send(w, msgs.slice(0, 1)); assert.match(line(w, 3), /Bulk Ignored/);
  }
});

test('32 notes at once: the unit leaves out what the page says', opt, () => {
  const at0 = (n) => Array.from({ length: n }, (_, i) => ({ tick: 0, note: 20 + i, vel: 100, gate: 240 })), long = Array.from({ length: 50 }, (_, i) => ({ tick: i * 120, note: 24 + i, vel: 100, gate: 60000 }));
  for (const [tracks, missing] of [[[at0(32)], 0], [[at0(33)], 1], [[at0(16), at0(16)], 0], [[at0(16), at0(16), at0(16)], 16], [[long], 18]]) {
    const m = unit(), s = { ...S.newSong(), tempo: 240, tracks: Array.from({ length: 4 }, (_, i) => (tracks[i] ? { events: tracks[i], length: 7000 } : null)) };
    assert.equal(S.leftOut(s).length, missing); send(m, S.songMessages(s)); m.ms(2500);
    assert.equal(play(m, 6000).log.filter(([, x]) => (x[0] & 0xf0) === 0x90 && x[2]).length, tracks.flat().length - missing);
  }
});

test('time signatures and chords, measure by measure', opt, () => {
  const m = unit(), M = Array.from({ length: 160 }, (_, i) => ({ measure: i, meter: [0x14, 0x1c, 0x24, 0x2a][i % 4] })), s = song(1, { meters: M });
  s.tracks[0].length = M.reduce((n, x) => { const { num, den } = meterOf(x.meter); return n + (num * 1920) / den; }, 0);
  s.chords = Array.from({ length: 40 }, (_, i) => ({ beat: i * 4 + 1, root: i % 12, type: (i * 5) % 27, bass: i % 3 ? 12 : (i * 7) % 12, push: i % 2 }));
  send(m, S.songMessages(s)); m.ms(2500);
  assert.deepEqual(Array.from(m.ram.slice(0x3d720, 0x3d720 + 160)), M.map((x) => x.meter));
  const slot = 0x3c11c + 26 * 8; let b = (m.ram[slot] << 8) | m.ram[slot + 1]; const got = [];
  for (let k = 0; k < 4 && b < 0xfe00; k++) { got.push(...m.ram.slice(b * 128, b * 128 + 128)); b = (m.ram[0x3c394 + b * 2] << 8) | m.ram[0x3c395 + b * 2]; }
  const want = [0xf0, 0, 0x80, 1, ...s.chords.flatMap((c, i) => [c.push ? 0xd2 : 0xd0, c.root, c.type === 25 ? 2 : c.type, c.bass, 0x1c, ...(i < 39 ? [0x80, 4] : [])])];
  assert.deepEqual(got.slice(0, want.length), want);
});

test('the QY300 answers nothing: no identity, no dump request', opt, () => {
  const m = unit(); m.out = [];
  for (const x of [[0xf0, 0x7e, 0x7f, 6, 1, 0xf7], [0xf0, 0x43, 0x20, 0x7a, 0xf7], [0xf0, 0x43, 0x20, 0x7e, ...Buffer.from('LM  0086SQ'), 0xf7], [0xf0, 0x43, 0x30, 0x4c, 0, 0, 0x7e, 0xf7]]) send(m, [x]);
  assert.deepEqual(m.out.filter((x) => x !== 0xfe && x !== 0xf8), []);
});
