// The MD16 editor against its OS 2.06 in the emulator (tools/cheetah/md16_board.mjs). Skipped without the firmware or tools.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../js/devices/defs/cheetah-md16-memory.js';
import * as P from '../js/devices/defs/cheetah-md16-params.js';
import * as S from '../js/devices/defs/cheetah-md16-model.js';
import def, { STOP_MS } from '../js/devices/defs/cheetah-md16.js';
import { step as nextSeed } from './helpers/random.js';

const url = new URL('../tools/cheetah/md16_board.mjs', import.meta.url);
const T = fs.existsSync(url) ? await import(url.href) : null;
const opts = { skip: T?.hasRom() ? false : 'no MD16 firmware here' };
const KEY = { UP: 0x42, DOWN: 0x43, MIDI: 0x44, FUNC: 0x45, TEMPO: 0x46, VOICE: 0x47, PATT: 0x48, PLAY: 0x49, RECORD: 0x4a, START: 0x4b, LEVEL: 0x41 };

/** A battery memory the OS made itself, once. */
let base = null;
const ready = (b) => { b.boot(); b.run(1500); return b; };
const fresh = () => { base ??= ready(new T.Board()).ram.slice(); return base; };
const overlay = (mem) => { const r = fresh().slice(); r.set(mem.slice(0, 8), 0xc8); r.set(mem.slice(8, M.HEAD), 0x1ba); r.set(mem.slice(M.HEAD), 0x300); return r; };
const memoryIn = (b) => Uint8Array.from([...b.ram.slice(0xc8, 0xd0), ...b.ram.slice(0x1ba, 0x200), ...b.ram.slice(0x300, 0x8000)]);
const boardWith = (m) => ready(new T.Board({ ram: overlay(M.buildMemory(m)) }));
const show = (b) => b.screen().join('|');
const squash = (t) => t.replace(/\s/g, '').toUpperCase();
const entry = (b) => Number(/^ ?(\d+)\)/.exec(b.screen()[0])?.[1] ?? 0);
/** Press a menu key until entry n shows. */
function menu(b, key, shift, n) { for (let i = 0; i < 40; i++) { b.key(key, { shift }); if (entry(b) === n) return; } assert.fail(`no entry ${n}: ${show(b)}`); }
/** Where a setting is: the key and number its help text gives. */
const placeOf = (help) => { const m = /^(SHIFT )?(\w+) (\d+)/.exec(help); return { shift: !!m[1] || m[2] === 'UTILS', key: KEY[m[2] === 'UTILS' ? 'MIDI' : m[2]], n: Number(m[3]), menu: `${m[1] ?? ''}${m[2]}` }; };
const first = (text) => text.split(' ')[0].replace('±', 'D');

/** Where the display shortens what the editor writes out. */
const NAMES = { rxStart: 'RX STRT/STOP', txStart: 'TX STRT/STOP', fxRepeats: 'FX RPTS', contTrigger: 'CONT TRIGGER', reTrigRepeats: 'RE-TRIG RPTS', envLength: 'ENV LENGTH' };
/** Every value of every setting, a memory for each round, read off the display. */
function settingsRound(from, to) {
  const wrong = [];
  let read = 0;
  for (let k = from; k < to; k++) {
    const m = S.emptyMemory(), want = new Map();
    for (const [, , , key, label, , c, help] of P.SETTINGS) {
      if (['mode', 'pattern', 'song'].includes(key) || /^chain\d/.test(key)) continue;
      const list = c === 'pattern' ? [[255, 'OFF'], ...Array.from({ length: M.PLACES }, (_, v) => [v, String(v + 1)])] : Array.isArray(c[0]) ? c : Array.from({ length: c[1] - c[0] + 1 }, (_, i) => [c[0] + i, String(c[0] + i)]);
      const [v, text] = list[list.length > 40 ? Math.min(list.length - 1, Math.round((k * (list.length - 1)) / 31)) : k % list.length];
      S.putSetting(m.head, key, v);
      want.set(key, { label, text: first(text), at: placeOf(help) });
    }
    if (S.setting(m.head, 'rxToTx')) want.get('txChannel').text = 'RX';
    const b = boardWith(m), menus = new Map();
    for (const [key, w] of want) { if (!menus.has(w.at.menu)) menus.set(w.at.menu, []); menus.get(w.at.menu).push([key, w]); }
    for (const list of menus.values()) {
      const by = new Map(list.map(([key, w]) => [w.at.n, [key, w]])), { key: code, shift } = list[0][1].at;
      for (let i = 0; i < 40 && by.size; i++) {
        b.key(code, { shift });
        const x = by.get(entry(b));
        if (!x) continue;
        by.delete(entry(b));
        const [key, w] = x, d = key === 'clikSample' ? (/CLIK SMP\. *(\S*)/.exec(b.screen()[0])?.[1] ?? '') || b.screen()[1] : b.screen()[1];
        read++;
        const word = NAMES[key.replace(/[AB]$/, '')] ?? w.label.slice(0, 6);
        if (key === 'clikTuning' && S.setting(m.head, 'chromTune')) continue; // in semitones then
        if (!squash(d).endsWith(squash(w.text)) || (key !== 'clikSample' && !squash(d).includes(squash(word)))) wrong.push(`${key}: ${w.label} ${w.text} / ${show(b)}`);
      }
      for (const [key] of by.values()) wrong.push(`${key}: entry not found`);
    }
  }
  return { wrong, read };
}
test('MD16 OS 2.06: the settings as its display shows them, 32 memories (1)', opts, () => { const r = settingsRound(0, 16); assert.deepEqual(r.wrong, []); assert.ok(r.read > 1200, String(r.read)); });
test('MD16 OS 2.06: the settings as its display shows them, 32 memories (2)', opts, () => { const r = settingsRound(16, 32); assert.deepEqual(r.wrong, []); assert.ok(r.read > 1200, String(r.read)); });

let seed = 7;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };

test('MD16 OS 2.06: every pad setting as its display shows it, pads of all four levels', opts, () => {
  const wrong = [], seen = new Set();
  const fields = [...P.SOUND_FIELDS, ...P.PAD_FIELDS];
  for (let k = 0; k < 8; k++) {
    const m = S.emptyMemory();
    for (let n = 0; n < M.SETUPS; n++) for (const f of fields) {
      const [lo, hi] = Array.isArray(f[5][0]) ? [0, 0] : f[5];
      const v = f[0] === 'sample' ? (rnd(9) ? rnd(41) : M.NO_SAMPLE) : hi ? lo + rnd(hi - lo + 1) : f[5][rnd(f[5].length)][0];
      if (f[0] === 'volume' && !P.read(m.pads, P.PAD_FIELDS[0], M.NOTES + M.SETUP * n)) continue; // the response has these bits then
      if (f[0] === 'response' && P.read(m.pads, P.PAD_FIELDS[0], M.NOTES + M.SETUP * n)) continue;
      P.write(m.pads, f, v, M.NOTES + M.SETUP * n);
      if (f[0] === 'fixed') m.pads[M.NOTES + M.SETUP * n] &= 0x80;
    }
    for (let i = 0; i < 64; i++) m.pads[i] = (i * 5 + k * 17) % 128;
    const b = boardWith(m);
    menu(b, KEY.VOICE, false, 1);
    let level = 0;
    for (const n of [k, 5 + k, 16 + rnd(16), 32 + rnd(16), 48 + rnd(48), 48 + rnd(48), 48 + rnd(48)]) {
      const pad = n < 48 ? n : 48 + Math.floor((n - 48) / 3), want = pad >> 4;
      while (level !== want) { b.key(KEY.LEVEL, { shift: true }); level = (level + 1) & 3; }
      b.key(pad & 15);
      const name = squash(M.setupName(n));
      for (let i = 0; i < 4 && !squash(b.screen()[0]).includes(name); i++) b.key(pad & 15, { shift: true });
      const fixed = P.read(m.pads, P.PAD_FIELDS[0], M.NOTES + M.SETUP * n);
      for (let e = 1; e <= 22; e++) {
        menu(b, KEY.VOICE, false, e);
        const f = fields.find((x) => x[6].startsWith(`VOICE ${e}.`) || x[6].startsWith(`VOICE ${e},`));
        if (!f) { if (e === 22 && !squash(b.screen()[1]).endsWith(`NB${m.pads[pad]}`) && !b.screen()[1].trim().endsWith(` ${m.pads[pad]}`)) wrong.push(`note ${m.pads[pad]} / ${show(b)}`); continue; }
        const text = f[0] === 'volume' && !fixed ? null : f[0] === 'response' && fixed ? 'FIX' : first(P.fieldText(f, P.read(m.pads, f, M.NOTES + M.SETUP * n)));
        if (text === null) continue;
        const d = f[0] === 'sample' && text !== 'OFF' ? /\) +(\d+) /.exec(b.screen()[0])?.[1] ?? '' : b.screen()[1].trim().split(/ +/).pop();
        seen.add(f[0]);
        if (d !== text || !squash(b.screen()[0]).includes(name)) wrong.push(`${M.setupName(n)} ${f[1]} ${text} / ${show(b)}`);
      }
      menu(b, KEY.VOICE, false, 1);
    }
  }
  assert.deepEqual(wrong.slice(0, 20), []);
  assert.equal(seen.size, fields.length);
});

/** The memory as the editor sends it: the short message, Stop, a program change, the memory at full wire speed. */
const load = (b, bytes) => { for (const x of [M.STOP, ...M.quiet(0, 1)]) b.send(x, STOP_MS); b.send(bytes, 100); };
const demo = () => M.parseMemory(def.simulate().state.memory);

test('MD16 OS 2.06: takes a memory of the editor while it plays, keeps it switched off, sends the same back', opts, () => {
  const b = boardWith(demo());
  menu(b, KEY.PATT, false, 1); b.key(KEY.START); b.run(700); // it plays pattern 1
  const m = demo();
  m.patterns[9] = m.patterns[1]; m.patterns[1] = null; m.songs[4] = m.songs[0];
  const mem = M.buildMemory(m);
  load(b, M.memoryMessage(mem));
  assert.match(show(b), /OK/);
  assert.deepEqual(memoryIn(b), mem);
  const c = b.again(); c.run(1500);
  assert.doesNotMatch(show(c), /COLD/);
  assert.deepEqual(memoryIn(c), mem, 'as it was after power off');
  menu(c, KEY.PATT, false, 1);
  assert.match(show(c), /BASIC.*PATT. +1/);
  for (let i = 0; i < 9; i++) c.key(KEY.UP);
  assert.match(show(c), /BUSY.*PATT. +10/);
  menu(c, KEY.PATT, true, 1);
  for (let i = 0; i < 4; i++) c.key(KEY.UP);
  assert.match(show(c), /DEMO.*SONG +5/);
  // out again, from the panel, as the editor asks for it
  menu(c, KEY.FUNC, true, 7);
  assert.match(show(c), /SYS EX DUMP/);
  const now = memoryIn(c), at = c.out.length;
  c.key(KEY.START); c.run(41000);
  const raw = Uint8Array.from(c.out.slice(at).filter((v) => v < 0xf8));
  assert.ok(M.isMemory(raw), String(raw.length));
  assert.deepEqual(M.memoryOf(raw), now);
  assert.doesNotThrow(() => M.parseMemory(M.memoryOf(raw)));
});

test('MD16 OS 2.06: live edits store the settings and pads alone, while it plays and with notes coming in', opts, () => {
  const t = def._test, m = demo(), b = boardWith(m);
  menu(b, KEY.PATT, false, 1); b.key(KEY.START); b.run(500);
  const g = { loadedKeys: new Set(), objectData: {} }, ctx = { loaded: g.loadedKeys }, st = t.stateOf(g);
  st.copy = M.parseMemory(memoryIn(b)); st.live = true;
  const pads = t.padsObject(st.copy.pads, 0);
  for (let i = 0; i < 12; i++) {
    const p = t.PAD_PARAMS[(i * 211) % 1900], before = memoryIn(b);
    pads[M.NOTES + M.SETUP * i + 2] = 20 + i;
    const out = def.objects[0].sendParam(p, 0, pads, ctx);
    b.send([0x90, 36 + i, 100], 5);
    assert.equal(out.length, 3); for (const x of out) b.send(x, x[0] === 0xf0 ? 60 : def.gapAfter(x));
    const now = memoryIn(b);
    assert.deepEqual(now.slice(M.HEAD, M.HEAD + M.PADS), pads.slice(0, M.PADS), `edit ${i}`);
    assert.deepEqual(now.slice(M.HEAD + M.PADS), before.slice(M.HEAD + M.PADS), 'patterns and songs untouched');
    assert.doesNotThrow(() => M.parseMemory(now));
  }
  const head = Uint8Array.from(st.copy.head); S.putSetting(head, 'tempo', 99); S.putSetting(head, 'foot1', 4);
  const out = def.objects[1].sendParam({}, 0, head, ctx);
  for (const x of out) b.send(x, x[0] === 0xf0 ? 60 : def.gapAfter(x));
  assert.equal(b.ram[0x1c7], 99); assert.equal(b.ram[0x1f9] & 7, 4);
  const c = b.again(); c.run(1500);
  assert.doesNotMatch(show(c), /COLD/);
  menu(c, KEY.TEMPO, false, 1);
  assert.match(show(c), /TEMPO +99/);
});

test('MD16 OS 2.06: a live edit arrives whole while it plays, records, follows MIDI clock and with sounds that do not end', opts, () => {
  const start = (b) => { menu(b, KEY.PATT, false, 1); b.key(KEY.START); };
  const strike = (b, n) => { for (let k = 0; k < n; k++) b.send([0x90, 36 + k, 100], 2); };
  const states = {
    plays: (b, i) => { start(b); b.run(400 + i * 31); strike(b, 4); },
    records: (b, i) => { menu(b, KEY.RECORD, false, 1); b.key(KEY.START); b.key(KEY.START); b.run(300 + i * 31); strike(b, 8); },
    clock: (b, i) => { b.ram[0xcd] = (b.ram[0xcd] & 63) | 64; b.send([0xfa], 20); for (let k = 0; k < 40 + i; k++) b.send([0xf8], 19); },
    sounds: (b, i) => { strike(b, 8); b.run(300 + i * 3); },
  };
  const m = demo();
  for (let n = 0; n < 8; n++) m.pads[M.NOTES + M.SETUP * n + 1] = 39; // in the made-up directory this one has no end
  for (const [name, state] of Object.entries(states)) for (let i = 0; i < 6; i++) {
    const b = boardWith(m);
    state(b, i);
    for (const x of M.quiet(0, 0)) b.send(x, STOP_MS);
    const was = memoryIn(b), next = was.slice();
    for (let n = 0; n < M.SETUPS; n++) next[M.HEAD + M.NOTES + M.SETUP * n + 2] = (i * 7 + n) % 127 + 1;
    b.send(M.firstPart(next, M.HEAD + M.PADS), 60);
    assert.deepEqual(memoryIn(b), next, `${name} ${i}`);
  }
});

test('MD16 OS 2.06: a song of 255 steps plays past step 128', opts, () => {
  const m = demo(), p = M.decodePattern(m.patterns[0]);
  m.patterns[4] = M.encodePattern({ ...p, name: 'SILENT', length: 96, hits: [] });
  m.patterns[5] = M.encodePattern({ ...p, name: 'HITS', length: 96, hits: p.hits.filter((x) => x.tick < 96) });
  m.songs[0] = M.encodeSong({ name: 'LONG', steps: Array.from({ length: M.MAX_STEPS }, (_, i) => ({ pattern: i < 200 ? 4 : 5, repeats: 1 })), tempo: 240, changes: [] });
  S.putSetting(m.head, 'mode', 1);
  const b = boardWith(m);
  menu(b, KEY.PATT, true, 1); b.key(KEY.START);
  b.run(49000); b.voiceWrites = []; b.run(500);
  assert.equal(b.voiceWrites.length, 0);
  b.run(3000);
  assert.ok(b.voiceWrites.length > 50);
});

test('MD16 OS 2.06: a recorded pattern is read hit for hit, and comes back the same', opts, () => {
  const m = S.emptyMemory();
  const put = (n, key, v) => P.write(m.pads, [...P.SOUND_FIELDS, ...P.PAD_FIELDS].find((f) => f[0] === key), v, M.NOTES + M.SETUP * n);
  put(1, 'opposite', 1); put(2, 'fixed', 1); put(2, 'volume', 9);
  for (const k of [48, 49, 50]) put(k, 'sample', 5 + k - 48); // PAD 49: three sounds
  put(51, 'sample', 8); put(52, 'sample', 9); // PAD 50: two
  const b = boardWith(m);
  menu(b, KEY.RECORD, false, 1); b.key(KEY.START); b.key(KEY.START); b.run(300);
  const list = [[36, 127], [37, 100], [38, 20], [36 + 48, 90], [36 + 49, 60]];
  for (const [n, v] of list) { b.send([0x90, n, v], 150); b.send([0x90, n, 0], 100); }
  b.key(KEY.START); b.run(500);
  const now = M.parseMemory(memoryIn(b)), st = S.stateOf({}); st.copy = now;
  const bytes = now.patterns[0];
  assert.ok(bytes);
  const p = S.patternModel(bytes, st, 0);
  assert.deepEqual(p.events.map((e) => e.note), list.map(([n]) => n));
  assert.deepEqual(p.events.map((e) => e.snd.length), [1, 1, 1, 3, 2]);
  assert.deepEqual(p.events.map((e) => e.opp), [0, 1, 0, 0, 0]);
  assert.equal(p.events[2].vel >> 2, 9, 'the fixed volume');
  assert.deepEqual(M.decodePattern(S.patternBytes(p, st, bytes)), M.decodePattern(bytes));
  // the same hits put in here give what the unit recorded
  const own = S.patternModel(null, st, 0);
  own.events = p.events.map(({ tick, note, vel }) => ({ part: 'M', tick, note, vel, gate: 12 }));
  assert.deepEqual(M.decodePattern(S.patternBytes(own, st)), M.decodePattern(bytes));
});

test('MD16 OS 2.06: it plays the hits of a pattern written here, and a song goes through its patterns', opts, () => {
  const m = demo();
  S.putSetting(m.head, 'tempo', 120); S.putSetting(m.head, 'playClik', 0);
  const starts = (b) => b.voiceWrites.length;
  const quiet = demo(); quiet.patterns[0] = M.encodePattern({ ...M.decodePattern(quiet.patterns[0]), hits: [] });
  const run = (mm, ms) => { const b = boardWith(mm); menu(b, KEY.PATT, false, 1); b.key(KEY.START); b.voiceWrites = []; b.run(ms); return b; };
  const a = starts(run(m, 3800)), z = starts(run(quiet, 3800));
  assert.ok(a > z + 25 * 5, `${a} writes to the voices with 25 hits, ${z} without`);
  const s = demo(); S.putSetting(s.head, 'mode', 1);
  const b = boardWith(s);
  menu(b, KEY.PATT, true, 1); b.key(KEY.START);
  const seen = new Set();
  for (let i = 0; i < 120; i++) { b.run(250); seen.add(squash(show(b))); }
  assert.ok([...seen].length > 10, [...seen].slice(0, 5).join(' '));
});

test('MD16 OS 2.06: MIDI in as the notes say: program change n, song select, controllers 7, 70 and 71', opts, () => {
  const b = boardWith(demo());
  b.send([0xc0, 3], 100); assert.equal(b.ram[0x1c8], 2);
  b.send([0xc0, 0], 100); assert.equal(b.ram[0x1c8], 2, '0 does nothing');
  b.send([0xb0, 7, 40], 100); assert.equal((b.ram[0xcd] >> 4) & 3, 1);
  b.send([0xb0, 71, 10], 100); assert.equal(b.ram[0xcf] & 7, 1);
  b.send([0xb0, 71, 100], 100); assert.equal(b.ram[0xcf] & 7, 1);
  assert.equal(b.ram[0xc8] & 8, 0); b.send([0xb0, 70, 10], 300); assert.equal(b.ram[0xc8] & 8, 8, 'the auxiliary pads are there');
  const m = M.parseMemory(memoryIn(b));
  assert.equal(m.aux.length, M.PADS); assert.deepEqual(M.parseMemory(M.buildMemory(m)), m);
});
