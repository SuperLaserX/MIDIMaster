// Yamaha DSR-1000: the editor's messages against the unit's own program in an emulator (tools/yamaha/dsr1000_emu.mjs). Skipped without the ROM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import def from '../js/devices/defs/yamaha-dsr1000.js';
import * as M from '../js/devices/defs/yamaha-dsr1000-format.js';
import * as V from '../js/devices/defs/yamaha-dsr1000-voice.js';
import * as S from '../js/devices/defs/yamaha-dsr1000-memory.js';
import * as Q from '../js/devices/defs/yamaha-dsr1000-sequence.js';
import { PRESETS, FACTORY_HASH } from '../js/devices/defs/yamaha-dsr1000-data.js';
import { hashBytes } from '../js/devices/defs/translate-helpers.js';

const TOOL = [fileURLToPath(new URL('../tools/yamaha/dsr1000_emu.mjs', import.meta.url)), 'z:/MIDIMaster/tools/yamaha/dsr1000_emu.mjs'].find(existsSync);
const ROM = process.env.DSR1000_ROM ?? [fileURLToPath(new URL('../re/yamaha/dsr1000/yamaha_dsr1000.bin', import.meta.url)), 'z:/MIDIMaster/re/yamaha/dsr1000/yamaha_dsr1000.bin'].find(existsSync);
const skip = !TOOL || !ROM || !existsSync(ROM) ? 'needs the DSR-1000 emulator and ROM' : false;
if (!skip) process.env.DSR1000_ROM = ROM;
const { DSR } = skip ? {} : await import(pathToFileURL(TOOL).href);
const [voice, pattern, , panel] = def.objects;

const boot = () => { const u = new DSR(); u.run(8e6); return u; };
/** Whole messages arrive as over a cable, each with the pause the editor leaves. */
const send = (u, list, after = 2e6) => { for (const m of list) { u.cpu.midiIn([...m]); u.run(m.length * 640 + def.gapAfter(m, {}) * 2000); } return u.run(after); };
const patternAt = (u, i) => { const o = 2 << 13 | 2 * (16 + i); return u.rom[o] << 8 | u.rom[o + 1]; };
const at = (u, kind, i = 0) => (kind === 'voice' ? 0x20ee + 81 * i : kind === 'pattern' ? patternAt(u, i) : kind === 'panel' ? 0x3f91 : 0x4100);
const SIZE = { voice: 81, pattern: 237, sequence: 7857, panel: 8 };
const memory = (u, kind, i) => u.ram.slice(at(u, kind, i), at(u, kind, i) + SIZE[kind]);
const sent = (u, routine) => { const n = u.cpu.tx.length; u.cpu.cc &= ~0x10; u.cpu.call(routine, { maxCycles: 4e8 }); u.run(3e6); return Uint8Array.from([...u.cpu.sent(n)].filter((b) => b < 0xf8)); };
const word = (u, a) => u.read(a) << 8 | u.read(a + 1);
const romVoice = (u, n) => { const p = word(u, 0x99a7 + 2 * n); return Uint8Array.from({ length: 81 }, (_, i) => u.rom[3 << 13 | (p + i) & 0x1fff]); };

test('DSR-1000: the panel routines of the unit and the editor make the same voice bytes', { skip }, () => {
  const u = boot(), c = u.cpu, ram = u.ram.slice(), own = c.ram.slice();
  const KEYS = { spectrum: [0xab70, 50, 4], volume: [0xab19, 50, 0], release: [0xae88, 53, 4], bril: [0xabcf, 53, 0], attack2: [0xad01, 58, 4], attack1: [0xac59, 58, 0], decay: [0xad2a, 60, 0], vibSpeed: [0xaf38, 73, 4], vibrato: [0xaec8, 73, 0], bend: [0xafa3, 74, 4], porta: [0xaf49, 74, 0] };
  const unit = (d, key, x) => {
    const [routine, a, shift] = KEYS[key];
    u.ram.set(ram); c.ram.set(own); u.ram.set(d, 0x2091); u.ram[0x2091 + a] = u.ram[0x2091 + a] & (shift ? 15 : 240) | x << shift;
    c.cc |= 0x10; c.reg[0x15] = c.reg[0x15] & 0x8f | 0x30; c.call(routine, { a: 0, b: 0, maxCycles: 2e6 });
    return u.ram.slice(0x2091, 0x2091 + 81);
  };
  for (let n = 40; n < 100; n++) {
    const d = romVoice(u, n); assert.ok(M.same(V.tidyVoice(d), d), `preset ${n}`);
    for (const key of Object.keys(KEYS)) for (let x = 0; x < 8; x++) assert.deepEqual([...V.setPanel(d.slice(), key, x)], [...unit(d, key, x)], `${n} ${key} ${x}`);
  }
});

test('DSR-1000: presets and factory voices are the ROM\'s, by name and by value', { skip }, () => {
  const u = boot(); assert.equal(PRESETS.length, 60);
  const whole = V.findPresets(u.rom); for (let n = 0; n < 60; n++) assert.ok(M.same(whole.slice(81 * n, 81 * n + 81), romVoice(u, 40 + n)));
  for (let i = 0; i < 40; i++) { const d = memory(u, 'voice', i); assert.equal(hashBytes(d.slice(0, 80)), FACTORY_HASH[i]); assert.ok(M.same(V.tidyVoice(d), d), `user ${i}`); }
});

test('DSR-1000: what the unit sends is read; its own dumps and the editor\'s single messages load the same, without a pause', { skip }, () => {
  const u = boot(), all = sent(u, 0xfd5c), m = M.parse(all);
  assert.ok(m.ok); assert.equal(all.length, 30263); assert.ok(def.recognise(all)); assert.equal(M.parse(sent(u, 0xfd15)).blocks.length, 40);
  assert.deepEqual([...M.parsePanel(sent(u, 0xfca0))], [...memory(u, 'panel')]);
  const demo = def.simulate().panel('all')[0], items = def.libraryItems([demo]);
  for (const list of [[demo], items.flatMap((x) => x.msgs)]) for (const running of [false, true]) {
    const v = boot(); if (running) send(v, [[0xfa]]);
    send(v, list, 4e6);
    for (const b of M.parse(demo).blocks) assert.ok(M.same(memory(v, b.kind, b.i), b.data), `${b.kind} ${b.i}`);
  }
});

test('DSR-1000: a message for another unit, a wrong sum and data on a wrong header change nothing', { skip }, () => {
  const u = boot(), before = u.ram.slice(0x20ee, 0x20ee + 3240), m = voice.toSyx(voice.init());
  for (const [i, v] of [[1, 0x42], [2, 0x74], [3, 0x0c]]) send(u, [m.map((b, k) => (k === i ? v : b))]);
  const bad = m.slice(); bad[bad.length - 2] ^= 1; send(u, [bad]); assert.ok(M.refuse(bad));
  assert.ok(M.same(u.ram.slice(0x20ee, 0x20ee + 3240), before));
});

test('DSR-1000: Hear edits: the voice arrives and its program change loads it, note by note new values reach the FM chip', { skip }, () => {
  const u = boot(), d = voice.init(); d[0] = 5 << 3 | 2; d.set([3, 17, 6, 1], 1); d.set([20, 41, 33, 5], 5);
  send(u, voice.sendAll.build(d, { channel: 0 })); assert.ok(M.same(memory(u, 'voice', 39), V.tidyVoice(d)));
  assert.deepEqual([...u.ram.slice(0x2091, 0x2091 + 80)], [...V.tidyVoice(d).slice(0, 80)]);
  u.fm = []; send(u, [[0x90, 60, 100]]);
  const last = (r) => { const l = u.fm.filter(([a]) => (a & 0xf8) === r); return l.at(-1)?.[1]; };
  assert.ok(u.fm.some(([a, v]) => a === 8 && v & 0x78), 'the note starts');
  const alg = last(0x20) ?? null; if (alg !== null) assert.equal(alg & 0x3f, d[0]);
  send(u, [[0x80, 60, 0]]);
  d[0] = 3 << 3 | 6; u.fm = []; send(u, voice.sendParam ? [M.message('voice', 39, V.tidyVoice(d)), [0xc0, 39]] : []); send(u, [[0x90, 60, 100]]);
  assert.equal(u.ram[0x2091], d[0]); assert.ok(u.fm.some(([a, v]) => (a & 0xf8) === 0x20 && (v & 0x3f) === d[0]), 'the new algorithm is in the chip');
});

test('DSR-1000 multi-channel receive: channel 15 plays the percussion, a voice stored and selected again is heard on channel 1', { skip }, () => {
  const u = boot(), drum = () => { u.fm = []; u.io = []; for (const m of def.groove.audition(def.groove.parts[0], M.SOUNDS[2][1], 110)) send(u, [m]); return [u.fm.some(([a, v]) => a === 8 && v & 0x78), u.io.some(([a]) => a === 0x801)]; };
  assert.deepEqual(drum(), [true, false]); // without it the note plays the upper voice, as the page says
  u.cpu.ram[0xea] = u.cpu.ram[0xda]; u.cpu.call(0xf87d, { a: 0, b: 0, maxCycles: 2e7 }); u.cpu.ram[0xda] = u.cpu.ram[0xea]; u.run(2e6); // MIDI MODE + rhythm selector 5
  assert.deepEqual(drum(), [false, true]);
  for (const d0 of [0x2a, 0x35]) {
    const d = voice.init(); d[0] = d0; u.fm = []; send(u, voice.sendAll.build(d, { channel: 0 })); send(u, [[0x90, 60, 100]]);
    assert.equal(u.fm.filter(([a]) => a === 0x20).at(-1)[1] & 0x3f, d0); assert.ok(u.fm.some(([a, v]) => a === 8 && v & 0x78)); send(u, [[0x80, 60, 0]]);
  }
});

test('DSR-1000 panel settings: every choice arrives; Start and Stop run the rhythm', { skip }, () => {
  const u = boot();
  for (const p of panel.params) {
    if (p.hidden) continue;
    const l = p.options.map(([v]) => v), few = l.length > 12 ? [l[0], l[1], l[l.length >> 1], l.at(-1)] : l;
    for (const v of few) {
      const d = panel.init(); if (p.set) p.set(d, v); else d[p.offset] = d[p.offset] & ~(((1 << (p.bits ?? 8)) - 1) << (p.shift ?? 0)) | v << (p.shift ?? 0);
      send(u, [panel.sendParam(p, v, d, {})]);
      const back = M.parsePanel(sent(u, 0xfca0)); assert.deepEqual([...M.tidyPanel(back)], [...M.tidyPanel(d)], `${p.key} ${v}`);
    }
  }
  const hits = () => { u.io = []; u.run(1.6e7); return u.io.length; }, quiet = hits();
  send(u, def.groove.transport.start()); const loud = hits(); send(u, def.groove.transport.stop()); const after = hits();
  assert.ok(loud > quiet && after < loud, `${quiet} ${loud} ${after}`);
});

test('DSR-1000 patterns: the factory patterns come back from the grid, event for event', { skip }, () => {
  const u = boot();
  for (let i = 0; i < 16; i++) { const d = memory(u, 'pattern', i), g = S.toGroove(d), again = S.toGroove(S.fromGroove(g).bytes); assert.deepEqual(again.events, g.events, `B${i + 1}`); }
  const d = pattern.init(); M.setHit(d, 0, 0, 3); send(u, [M.message('pattern', 3, M.tidyPattern(d)), pattern.slots.recall('u', 3, {})]); assert.ok(M.same(memory(u, 'pattern', 3), M.tidyPattern(d)));
  assert.equal(M.parsePanel(sent(u, 0xfca0))[2], 19);
});

test('DSR-1000 sequencer: the unit takes the first settings when its tracks are lit, then plays every event of the page on its tick', { skip }, () => {
  const e = (track, at, kind, value) => Q.changeEvent(track, { at }, { kind, ...(value === undefined ? {} : { value }) }), A = M.START;
  const rhythm = [e('rhythm', A, 'rhythm', 3), e('rhythm', A, 'tempo', 20), e('rhythm', 0, 'volume', 90), e('rhythm', 96, 'fill', 1), e('rhythm', 130, 'tempo', 0x82), e('rhythm', 288, 'rhythm', 18)];
  const chord = [e('chord', A, 'volume', 100), e('chord', A, 'chord', 0x00), e('chord', 48, 'chord', 0x19), e('chord', 127, 'volume', 70), e('chord', 128, 'chord', 0x35), e('chord', 250, 'chord', 0xe7), e('chord', 300, 'chord', 0xff)];
  const d = M.buildSequence({ rhythm: { events: rhythm, end: 384 }, chord: { events: chord, end: 384 } }); assert.equal(M.refuse(M.message('sequence', 0, d)), null);
  const u = boot(), c = u.cpu, r = c.ram; send(u, [M.message('sequence', 0, d)]);
  const seen = { rhythm: [], chord: [], ends: [] }; let ticks = null, last = 0, lit = false, open = false;
  const watch = (cycles, done = () => false) => {
    for (const end = c.cycles + cycles; c.cycles < end && !done();) {
      if (c.pc === 0xc24c && !lit) { r[0x93] = 0x11; lit = true; } // both tracks' buttons, pressed as the panel is read
      if (ticks !== null && r[0x9b] !== last) { ticks++; last = r[0x9b]; }
      const at = ticks ?? A;
      if (c.pc === 0xeedb && r[0xcc] !== 0xbe) seen.rhythm.push([at, r[0xcc], r[0xcd]]); // the event's code and value
      if (c.pc === 0xef0a) { seen.chord.push([at, r[0xcc]]); open = true; }
      if (c.pc === 0xef27 && open) { open = false; const x = seen.chord.at(-1); if (x[1] === 0xbe) seen.chord.pop(); else if (x[1] < 0xa0) x.push(r[0xb8], [...r.slice(0xc0, 0xc4)].filter(Boolean)); else x.push(r[0xa9]); }
      if (c.pc === 0xee22 || c.pc === 0xee26) seen.ends.push(at);
      c.step();
    }
  };
  watch(4e6); assert.deepEqual([seen.rhythm.length, seen.chord.length], [2, 2]); // stopped: the first settings only
  c.midiIn([0xfa]); ticks = 0; last = r[0x9b]; watch(6e7, () => seen.ends.length >= 2);
  const CODE = { tempo: 0xa0, volume: 0xa1, fill: 0xa2 }, near = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => x[0] - b[i][0] >= 0 && x[0] - b[i][0] <= 1), JSON.stringify([a.map((x) => x[0]), b.map((x) => x[0])]));
  const want = rhythm.map((x) => (x.kind === 'rhythm' ? [x.at, x.value] : [x.at, CODE[x.kind], x.value])), got = seen.rhythm.map(([t, k, v]) => (k < 32 ? [t, k] : [t, k, v]));
  near(got, want); assert.deepEqual(got.map((x) => x.slice(1)), want.map((x) => x.slice(1)));
  const wantC = chord.map((x) => (x.kind === 'volume' ? [x.at, x.value] : [x.at, x.value, x.notes])), gotC = seen.chord.map((x) => (x[1] === 0xa0 ? [x[0], x[2]] : [x[0], x[2], x[3]]));
  near(gotC, wantC); assert.deepEqual(gotC.map((x) => x.slice(1)), wantC.map((x) => x.slice(1)));
  near(seen.ends.map((x) => [x]), [[384], [384]]);
});
