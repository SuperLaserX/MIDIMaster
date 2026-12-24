// Behringer RD-8: the editor's messages, values and texts against the unit's own OS 2.0.6, run in tools/behringer/rd8_emu.py.
// Skips without the update file or the emulator (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def from '../js/devices/defs/behringer-rd8.js';
import * as X from '../js/devices/defs/behringer-rd8-codec.js';
import * as V from '../js/devices/defs/behringer-rd8-params.js';
import * as R from '../js/devices/defs/behringer-rd8-groove.js';
import { simulate } from '../js/devices/defs/behringer-rd8-sim.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const CHECK = 'tools/behringer/rd8_check.py';
const BIN = ['z:/firmwares/Behringer/RD-8.bin', 'z:/firmwares/Behringer/RD-8/RD-8.bin', 're/behringer/rd8/RD-8.bin'].find((f) => fs.existsSync(f));
const opt = { skip: !(BIN && fs.existsSync(CHECK) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0) };
const { M, G, P, S, F, SHARED } = X, random = rng(8), noise = (n) => Uint8Array.from({ length: n }, () => Math.floor(random() * 256));
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const obj = (key) => def.objects.find((o) => o.key === key), ctx = { deviceId: 0, data: {}, loaded: new Set() };

function run(cases) {
  const r = spawnSync('python', ['-I', CHECK, BIN], { input: JSON.stringify(cases, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v)), maxBuffer: 1 << 28, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr?.slice(-1500));
  return JSON.parse(r.stdout);
}
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const taken = (x) => assert.deepEqual(x.usb.map(X.answerOf), [true]);

test('RD-8 OS 2.0.6: patterns, songs and settings stored and read, over USB and MIDI', opt, () => {
  const a = noise(X.PATTERN), b = noise(X.PATTERN), s = noise(X.SONG), g = X.cleanSettings(noise(X.SETTINGS)); g[G.usbOut] = 3; g[G.id] = 9;
  const raw = (flags, x, y, d) => X.message(0, 0x78, flags, x, y, ...X.pack(d)); // as it is, not put right first
  const r = run([
    [['usb', M.storePattern(0, 0, 3, a)], ['live', 3], ['stored', 0, 3], ['usb', M.request(0, F.PATTERN, 0, 3)], ['usb', M.request(0, F.STORED_PATTERN, 0, 3)]],
    [['usb', M.storePattern(0, 7, 15, b)], ['stored', 7, 15], ['usb', M.request(0, F.PATTERN, 7, 15)], ['live', 15]],
    [['usb', raw(0x41, 0, 5, b)], ['live', 5]], [['usb', raw(0x40, 0, 0, s)], ['song'], ['storedSong', 0]], [['usb', M.storeSong(0, 9, s)], ['storedSong', 9], ['usb', M.request(0, F.SONG, 9, 0)]],
    [['settings'], ['usb', M.settings(0, g)], ['settings'], ['storedSettings'], ['usb', M.request(9, F.SETTINGS)]],
    [['din', M.storePattern(0, 2, 2, a)], ['stored', 2, 2], ['din', M.storeSong(0, 2, s)], ['storedSong', 2], ['din', M.settings(0, g)], ['settings']],
    // why it is as it is: a song written with 10 is not stored, and a pattern asked for at the MIDI socket comes cut off
    [['song'], ['usb', raw(0x10, 4, 0, s)], ['storedSong', 4]], [['din', M.request(0, F.PATTERN, 0, 1), 80]], [['din', M.request(0, F.SONG, 0, 0), 80]], [['din', M.request(0, F.SETTINGS), 80]],
  ]);
  const ca = X.cleanPattern(a), cb = X.cleanPattern(b), cs = X.cleanSong(s);
  taken(r[0][0]); eq(r[0][1], ca); eq(r[0][2], ca); for (const k of [3, 4]) { const x = X.dumpOf(r[0][k].usb[0]); eq(x.data, ca); assert.deepEqual([x.song, x.pattern, x.inUse], [0, 3, k === 3]); }
  taken(r[1][0]); eq(r[1][1], cb); eq(X.dumpOf(r[1][2].usb[0]).data, cb); assert.notDeepEqual(r[1][3], Array.from(cb), 'the song in use is another one');
  eq(r[2][1], cb, 'what the OS puts right'); eq(r[3][1], cs); eq(r[3][2], cs); eq(r[4][1], cs); eq(X.dumpOf(r[4][2].usb[0]).data, cs);
  const want = Uint8Array.from(g); want[G.song] = r[5][0][G.song]; want[G.pattern] = r[5][0][G.pattern]; eq(r[5][2], want); eq(r[5][3], want); eq(X.dumpOf(r[5][4].usb[0]).data, want);
  eq(r[6][1], ca); eq(r[6][3], cs); eq(r[6][5], want); assert.equal(r[6][0].usb.length, 0, 'no answer to what came by MIDI');
  eq(r[7][2], r[7][0]); assert.notDeepEqual(r[7][2], Array.from(cs)); assert.equal(X.dumpOf(r[8][0].din), null); assert.equal(X.dumpOf(r[9][0].din)?.kind, 'song'); assert.equal(X.dumpOf(r[10][0].din)?.kind, 'settings');
});

test('RD-8 OS 2.0.6: every setting sent at once lands in its place; the texts are the display\'s', opt, () => {
  const o = obj('system'), cases = [], want = [], texts = [], shown = [];
  // the page and item of each setting in the unit's SETTINGS menu
  const MENU = { midiIn: [1, 0], midiOut: [1, 1], toUsb: [1, 2], softThru: [1, 3], id: [1, 4], usbIn: [2, 0], usbOut: [2, 1], toMidi: [2, 2], pref0: [3, 0], pref1: [3, 1], pref2: [3, 2], pref3: [3, 3], clockMode: [3, 4], chain: [5, 0], ...Object.fromEntries([4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n, i) => [`pref${n}`, [5, i + 1]])) };
  for (const p of V.SETTINGS_PARAMS.filter((x) => x.live)) {
    const { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, 60, max]) {
      const d = X.initSettings(); writeParam(d, p, v); cases.push([...list(o.sendParam(p, v, d, ctx)).map((m) => ['usb', m]), ['settings'], ['storedSettings']]); want.push([p, v, d]);
      if (MENU[p.key]) { texts.push([['text', ...MENU[p.key], p.offset, v]]); shown.push([p, v]); }
    }
  }
  const r = run([[['settings']], ...cases, ...texts]); eq(r[0][0], X.initSettings(), 'a new unit');
  want.forEach(([p, v, d], i) => { eq(r[1 + i].at(-2), d, `${p.key} ${v}`); if (p.key !== 'id') eq(r[1 + i].at(-1), d, `${p.key} ${v} kept`); });
  const plain = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  shown.forEach(([p, v], i) => { const t = r[1 + want.length + i][0], own = plain(formatParam(p, v)); assert.equal(plain(t.value), { global: 'glob', pattern: 'patt' }[own] ?? own, `${p.key} ${v} (${t.title})`); });
  // what the OS refuses is not on the lists
  const bad = run([[['usb', M.prefs(0, Object.assign(X.initSettings(), { [G.prefs + 9]: 2 }))]], [['usb', M.prefs(0, Object.assign(X.initSettings(), { [G.prefs + 10]: 0 }))]], [['usb', M.trigger(0, Object.assign(X.initSettings(), { [G.triggers]: 12 }), 0)]], [['repeats', 0], ['repeats', 1], ['repeats', 255]]]);
  for (const x of bad.slice(0, 3)) assert.deepEqual(x[0].usb.map(X.answerOf), [false]); assert.deepEqual(bad[3].map((x) => x.trim()), ['hold', '1', '255']);
});

test('RD-8 OS 2.0.6: a pattern made on the grid plays as it says', opt, () => {
  const settings = X.initSettings(); settings[G.clockSource] = 2; settings[G.notes + 6] = 61; settings[G.prefs + 2] = 2; settings[G.prefs + 7] = 2; settings[SHARED.settings.poly] = 0;
  const base = X.initPattern(); base[P.last] = 8; const m = R.patternModel(base), hit = (tick, note, more) => m.events.push({ part: 'RD', tick, note, vel: 100, gate: 1, ...more });
  hit(0, 36); hit(1, 40, { repeat: 1 }); hit(2, 45, { repeat: 2 }); hit(3, 47, { repeat: 3 }); hit(4, 50, { repeat: 4 }); hit(5, 37, { prob: 1 }); hit(6, 42, { flam: 1 }); m.events.push({ part: 'RD', tick: 0, ctl: 'accent', value: 1 }, { part: 'RD', tick: 7, ctl: 'random', value: 1 });
  const d = R.patternBytes(m, base); writeParam(d, V.PATTERN_PARAMS.find((p) => p.key === 'rv7'), 1);
  const never = Uint8Array.from(d), always = Uint8Array.from(d); never[SHARED.pattern.probability] = 0; always[SHARED.pattern.probability] = 100;
  const poly = X.initPattern(); poly[P.last] = 4; poly[SHARED.pattern.poly] = 1; for (let t = 0; t < 12; t++) poly[P.poly + t] = t === 2 ? 3 : 4; poly[P.track(1)] = 1; poly[P.track(2)] = 1;
  const triplets = X.initPattern(); triplets[SHARED.pattern.stepSize] = 1; triplets[P.track(1)] = 1; triplets[P.track(1) + 2] = 1;
  const muted = Uint8Array.from(always); writeParam(muted, V.PATTERN_PARAMS.find((p) => p.key === 'mute0'), 1); const mute = Uint8Array.from(settings); mute[G.prefs + 12] = 2;
  const play = (p, n, clocks = 6, s = settings) => [['usb', M.settings(0, s)], ['usb', M.storePattern(0, 0, 0, p)], ['steps', n, clocks], ['playing'], ['usb', [0xfc]], ['playing']];
  const r = run([play(always, 9), play(never, 8), play(poly, 8), play(triplets, 3, 8), play(muted, 1, 6, mute)]);
  const on = (steps) => steps.map((x) => x.filter((e) => e[0] === 0x90 && e[2]).map((e) => [e[1], e[2]]));
  // the last of eight repeats comes as the next step begins here: the test's clock is coarser than a real one
  const first = on(r[0][2]), n = (note) => first.flat().filter((e) => e[0] === note).length;
  assert.deepEqual([36, 40, 45, 47, 50, 37, 42, 61].map(n), [2, 1, 2, 4, 8, 1, 1, 1]); [[0, 36], [1, 40], [2, 45], [3, 47], [4, 50], [5, 37], [6, 42], [7, 61], [8, 36]].forEach(([i, note]) => assert.ok(first[i].some((e) => e[0] === note), `step ${i + 1}`));
  first.forEach((x, i) => x.forEach((e) => assert.equal(e[1], i % 8 ? 100 : 127, 'the accent')));
  const none = on(r[1][2]).flat().map((e) => e[0]); assert.ok(!none.includes(37), 'probability 0'); assert.ok(none.includes(42), 'a step without it plays');
  assert.deepEqual(on(r[2][2]).map((x) => x.map((e) => e[0]).sort()), [[36, 40], [], [], [40], [36], [], [40], []], 'polymeter: 3 against 4');
  assert.deepEqual(on(r[3][2]).map((x) => x.length), [1, 0, 1], '1/8T: 8 clocks a step'); assert.deepEqual(on(r[4][2]), [[]], 'muted');
  for (const x of r) assert.deepEqual([x[3], x[5]], [1, r[0][5]]);
});

test('RD-8 OS 2.0.6: notes and the cutoff by channel, dumps of OS 1, USB out off, and what stops it', opt, () => {
  const s = (change) => { const d = X.initSettings(); Object.assign(d, change); return d; }, live = obj('live').params[0];
  const at = (d) => ({ ...ctx, data: { system: d }, loaded: new Set(['system']) }), six = s({ [G.usbIn]: 5 }), out = s({ [G.usbIn]: 17, [G.usbOut]: 5 });
  const d = X.cleanPattern(noise(X.PATTERN)), g = X.cleanSong(noise(X.SONG)), old = (kind, pre, data) => [0xf0, 0, 0x20, 0x32, 0x30, 0, 0x10, kind, 0x30, 0, 0, 0, 0, 0, 0, ...pre, ...X.pack(data), 0xf7];
  const olds = [old(2, [5, 7], d), old(6, [3], d), old(4, [4], g), old(8, [], g)], clocked = M.settings(0, s({ [G.clockSource]: 2 })), started = [['usb', clocked], ['usb', [0xfa], 2], ['usb', [0xf8], 2], ['playing']];
  const r = run([
    [['usb', M.settings(0, six)], ['usb', live.send(100, at(six))], ['cutoff'], ['usb', [0xb0, 74, 5]], ['cutoff']], [['usb', M.settings(0, out)], ['usb', [0xb5, 74, 9]], ['cutoff'], ['usb', [0xb0, 74, 9]], ['cutoff']],
    [['usb', olds[0]], ['stored', 5, 7]], [['usb', olds[1]], ['live', 3]], [['usb', olds[2]], ['storedSong', 4]], [['usb', olds[3]], ['song']],
    [['usb', M.settings(0, s({ [G.usbOut]: 16 }))], ['usb', M.request(0, F.SETTINGS)], ['usb', M.version(0)]],
    [...started, ['usb', M.request(0, F.PATTERN, 0, 0), 60], ['playing'], ['usb', M.prefs(0, X.initSettings())], ['playing'], ['usb', M.storePattern(0, 0, 0, d)], ['playing']],
    [...started, ['usb', M.storeSong(0, 8, g)], ['playing']], [...started, ['usb', M.settings(0, s({}))], ['playing']],
  ]);
  assert.equal(r[0][2], (100 << 5) | 31); assert.equal(r[0][4], r[0][2], 'another channel'); assert.equal(r[1][2], r[1][4]); assert.notEqual(r[1][2], (9 << 5) | 31, 'USB in "out" takes no controller'); assert.equal(live.send(9, at(out)), null);
  eq(r[2][1], d); eq(r[3][1], d); eq(r[4][1], g); eq(r[5][1], g);
  olds.forEach((o, i) => { const x = X.dumpOf(o); assert.equal(x.old, true); eq(x.data, i < 2 ? d : g); }); assert.deepEqual(olds.map((o) => X.dumpOf(o)).map((x) => [x.song, x.pattern]), [[5, 7], [null, 3], [4, 0], [null, 0]]);
  assert.equal(r[6][1].usb.length, 0); eq(X.parse(r[6][2].usb[0]).data, [0, 2, 0, 6]);
  assert.deepEqual([r[7][3], r[7][5], r[7][7], r[7][9]], [1, 1, 1, 0]); assert.equal(r[8].at(-1), 0); assert.equal(r[9].at(-1), 0);
});

test('RD-8 OS 2.0.6: the demo unit answers as the OS does', opt, () => {
  const p = X.cleanPattern(noise(X.PATTERN)), g = X.cleanSong(noise(X.SONG)), s = X.initSettings(); s[G.id] = 4; s[G.midiOut] = 7;
  const msgs = [M.version(0), X.message(0, 0x02), M.request(0, F.SETTINGS), M.storePattern(0, 0, 2, p), M.request(0, F.PATTERN, 0, 2), M.storePattern(0, 3, 2, p), M.request(0, F.PATTERN, 3, 2), M.request(0, F.STORED_PATTERN, 0, 2), M.storeSong(0, 0, g), M.request(0, F.SONG, 0), M.storeSong(0, 6, g), M.request(0, F.SONG, 6),
    M.channels(0, s), M.chain(0, X.initSettings()), M.prefs(0, X.initSettings()), X.message(0, 0x2a, 3), X.message(0, 0x1b, 4), X.message(0, 0x2c, 0, 12), X.message(0, 0x1a, 105), X.message(0, 0x28, 0, 2, 0), M.settings(0, s), M.request(4, F.SETTINGS), M.request(5, F.SETTINGS), X.message(0, 0x78, 0x41, 0, 0, 1, 2)];
  const [r] = run([msgs.map((m) => ['usb', m])]), sim = simulate();
  const seen = (x) => { const y = X.dumpOf(x); return y ? [Array.from(x.slice(0, 12)), Array.from(y.data)] : Array.from(x); }; // the OS fills the last group with whatever was there
  msgs.forEach((m, i) => assert.deepEqual(sim.handle(Uint8Array.from(m)).map(seen), r[i].usb.map(seen), `message ${i}: ${def.describe(m)}`));
});
