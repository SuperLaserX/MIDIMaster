// The U-220 and U-20 editors against the units' own operating systems (1.00, 1.01, 1.02 and 1.03, 3.03) run in
// tools/roland/la/u220.mjs: every setting with the display's texts, the tones, whole objects, and reading, storing, playing and whole
// dumps through the app's own queue in real time. Skipped without the images in re/roland/u220 and re/roland/u110.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as U from '../js/devices/defs/roland-u220-data.js';
import u220 from '../js/devices/defs/roland-u220.js';
import u20 from '../js/devices/defs/roland-u20.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';

const RE = new URL('../re/roland/', import.meta.url), file = (n) => new URL(n, RE), WAVES = [...[0, 1, 2, 3].map((i) => `u110/wave${i}.bin`), 'u220/wave4.bin', 'u220/wave5.bin'];
const ROMS = { '1.00': 'u-220-v100', 1.01: 'u-220-v101', 1.02: 'u-220-v102', 1.03: 'u-20-v103', 3.03: 'u-20-v303' }, isU20 = (v) => v === '1.03' || v === '3.03', defOf = (v) => (isU20(v) ? u20 : u220);
const cardFile = (n) => file(`cm32p/cards/sn-u110-${String(n).padStart(2, '0')}.bin`), skip = { skip: ![...WAVES, ...Object.values(ROMS).map((r) => `u220/${r}.bin`)].every((n) => existsSync(file(n))) && 're/roland/u220 is missing' };
let boxes = null;
/** A unit after its memory was set up by its own "Memory Initialize"; the U-20 with a RAM card. */
async function unit(v, cards = [], ram = true) {
  const M = await import('../tools/roland/la/u220.mjs'), { uncross } = await import('../tools/roland/la/u110.mjs'), load = (f) => new Uint8Array(readFileSync(f)); boxes ??= WAVES.map((n) => uncross(load(file(n))));
  const m = new M.U220({ kind: isU20(v) ? 'u20' : 'u220', rom: load(file(`u220/${ROMS[v]}.bin`)), waves: boxes, cards: cards.map((n) => uncross(load(cardFile(n)))), card: isU20(v) && ram ? new Uint8Array(0x8000) : null }).boot(6000);
  m.ms(2500); m.press(0x6d); m.ms(6000); m.out = []; if (v === '1.03') m.fixed[0x3e5] |= 0x20; return m; // Rx SysEx is Off in 1.03 until the panel switches it on
}
const obj = (def, key) => def.objects.find((o) => o.key === key), byKey = (o, k) => o.params.find((p) => p.key === k);
const context = () => ({ deviceId: 16, channel: 0, data: {}, loaded: new Set() });
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const few = (l, n) => (l.length <= n ? l : [l[0], l[1], l[l.length >> 1], l.at(-1)]);
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Every setting anywhere in its range; the reserves together at most 30. */
const random = (o) => { const d = o.init(); for (const p of o.params) { const v = values(p); if (p.label === 'Voice Reserve') writeParam(d, p, rnd(5)); else writeParam(d, p, v[rnd(v.length)]); } return o.key === 'chord' ? o.fromSyx(bytes(o.toSyx(d, context()))) : d; };
const same = (a, b, msg = 'the unit holds what the editor shows') => assert.deepEqual(Array.from(a), Array.from(b), msg);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), bytes = (m) => list(m).map((x) => Uint8Array.from(x));
const sysexOf = (out) => { const r = []; let c = null; for (const b of out) { if (b === 0xfe) continue; if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { r.push(Uint8Array.from(c)); c = null; } } return r; };
/** Where the OS keeps what is played, and its memory (battery RAM from 10000h on; the RAM card apart). */
const LIVE = { system: (u) => (u ? 0x13e0 : 0x1400), performance: () => 0x1430, patch: (_u, n) => 0x1480 + 32 * n, rhythm: () => 0x1540, keyboard: () => 0x1400, chord: (_u, n) => 0x1a80 + 112 * n };
const STORE = { u220: { performance: 0x3000, patch: 0x4400, rhythm: 0x5400, map: 0x2800 }, u20: { keyboard: 0x2800, chord: 0x3000, performance: 0x3380, patch: 0x4780, rhythm: 0x5780 } };
const live = (m, key, size, n = 0) => (key === 'map' ? m.ram.slice(0x2800, 0x2800 + size) : m.bytes(LIVE[key](m.kind === 'u20', n), size));
/** Runs on until the unit has taken what was sent (its display work comes first at times). */
function settled(m, o, n, d) { for (let i = 0; i < 400 && live(m, o.key, o.size, n).some((x, k) => x !== d[k]); i++) m.ms(10); }
/** The value of the item open on the display, until it reads `want` (it blinks). */
function shown(m, n, want) { const x = m.items().get(n); let t = ''; for (let i = 0; i < 90; i++) { if (i % 12 === 0) m.open(n); m.ms(i % 12 ? 23 : 40); t = m.lines()[1].slice(x.col, x.col + x.width); if (t.trim() === want) return true; } return JSON.stringify(t); }
const text = (p, v) => {
  let t = p.options ? p.options.find(([o]) => o === v)[1] : String(formatParam(p, v));
  if (p.label === 'Card') return v ? t.slice(0, 2) : 'I'; if (p.label === 'Pgm#' || p.label.endsWith('Timbre')) return t.replace('T-', ''); if (/^(R-|#)\d$/.test(t)) return t.slice(1).replace('-', '');
  t = t.replace(/^#(\S+).*/, '$1').replace(/ \(.*/, '').replace(/^([A-G]#?)-1$/, '$1\x04').replace(/ Hz$/, '');
  return t === '0' && (p.bias || p.options) && p.key !== 'chOff1' && p.label !== 'Source' ? '\x010' : t;
};
/** The item of the OS for a parameter: the same bits of the same word, on an edit page. */
function itemOf(m, key, p) {
  let at = LIVE[key](m.kind === 'u20', 0) + (p.offset & ~1); const shift = (p.shift ?? 0) + 8 * (p.offset & 1);
  if (p.part !== undefined) at -= 8 * p.part; if (key === 'rhythm' && p.section !== 'common') at -= U.INST * (p.a2 - U.FIRST);
  return [...m.items()].find(([, x]) => x.addr === at && x.shift === shift && x.width && /Edit/.test(x.top) && !/Test/.test(x.label));
}

const CALLED = { 'Output Asgn': 'Asgn', Lvl: 'Lvl', 'Chord 1': 'Chord', 'Env A': 'Env', 'Env D': 'Env', 'Env S': 'Env', 'Env R': 'Env', 'Velo Offset': 'Offset', 'Velo Sens': 'Sens', 'Bender Range down': 'Bender Range', 'Bender Range up': 'Bender Range', 'Rhythm Set': 'Rhythm', Assign: 'Assign' };
for (const v of Object.keys(ROMS)) test(`OS ${v}: every setting in its place, as the display writes it`, skip, async () => {
  const m = await unit(v), def = defOf(v), ctx = context(), full = v === '1.02' || v === '3.03', none = [];
  for (const o of def.objects) {
    if (o.key === 'map' || o.key === 'chord') continue;
    const n = o.key === 'patch' ? 3 : 0, key = 37; o.target?.set(String(n)); let d = random(o); if (o.key === 'system') { writeParam(d, byKey(o, 'dev'), 16); d[5] |= 0x20; }
    if (o.key === 'patch' || o.key === 'rhythm') for (const p of o.params) if (p.label === 'Card') writeParam(d, p, 0);
    m.midi(list(o.toSyx(d, ctx)), { gap: 30, quiet: 400 }); same(live(m, o.key, o.size, n), d, `the whole ${o.label}`);
    for (const p of o.params) {
      if (o.key === 'rhythm' && p.section !== 'common' && p.a2 !== key) continue;
      if (p.part !== undefined && p.part !== (p.at & 15) % 6) continue; if (v === '1.03' && LATE.test(p.key)) { none.push(p.label); continue; } // each setting on some part; all of them are in the whole patch above
      const x = itemOf(m, o.key, p), all = p.key === 'dev' ? [16] : p.dynamic && p.reserve ? values({ ...p, ...p.dynamic(d) }) : values(p), some = few(all, full ? 20 : 3).slice(full ? 0 : -2);
      if (!x) none.push(p.label);
      m.fixed[0x2dc] = o.key === 'patch' ? n : p.part ?? 0; m.fixed[0x2de] = key - U.FIRST;
      for (const y of some) {
        const old = readParam(d, p); d = d.slice(); writeParam(d, p, y); m.midi(list(o.sendParam(p, y, d, ctx)), { quiet: 10 }); settled(m, o, n, d); same(live(m, o.key, o.size, n), d, `${o.key} ${p.key} ${y}`);
        // nobody sees more reserve than is left
        if (x && !(p.key === 'vSens' && v === '1.03' && !y) && !(p.label === 'Card' && y) && !['timbre', 'set'].includes(p.key.split('_')[1])) { let l = shown(m, x[0], text(p, y)); if (l !== true) { m.midi(list(o.sendParam(p, y, d, ctx)), { quiet: 300 }); l = shown(m, x[0], text(p, y)); } // a page opened from outside may take a turn of the value dial
          assert.equal(l, true, `${p.key} ${p.label} ${text(p, y)}: ${l}`); const label = CALLED[p.label] ?? p.label.replace(/ (control|moves)$/, '').replace(/ (Lo|Hi)$/, '').replace(/^(Chord \d|Arpeggio) /, ''); if (full && !['Card', 'Tone', 'Timbre', 'Chorus', 'Reverb'].includes(p.label)) assert.ok(squash(x[1].label + x[1].top).includes(squash(label.replace(/ \(.*/, ''))), `${label}: ${x[1].label}`); }
        if (p.label === 'Voice Reserve') { writeParam(d, p, old); m.midi(list(o.sendParam(p, old, d, ctx)), { quiet: 15 }); }
      }
    }
    o.target?.set('0');
  }
  // the three buttons and the second chord of a keyboard patch have no page (Chord 2 shares that of chord 1); OS 1.03 has fewer pages
  assert.deepEqual([...new Set(none)].sort(), v === '3.03' ? NO_PAGE : v === '1.03' ? [...NO_PAGE, 'Boost', 'Rx Hold', 'Rx Pan', 'Rx Volume'].sort() : []);
});
const LATE = /_(rxVol|rxPan|rxHold|boost)$/; // settings that OS 1.03 does not have
const NO_PAGE = ['Arpeggio button', 'Chord 2', 'Chord 2 KeyOffset', 'Chord 2 Retrig', 'Chord button', 'Transpose button'];
const squash = (s) => s.toLowerCase().replace(/lvl/g, 'level').replace(/[^a-z0-9]/g, '');

/** The unit's memory filled as the demo unit's: sounds of our own under every number. */
function fill(m, def) {
  const sim = def.simulate().state, u = m.kind; def._test.L.areas.forEach((a, i) => { if (a.key === 'map' || !a.live) { const at = STORE[u][a.key]; if (a.bank) m.ramCard?.set(sim.area[i], at - 0x2800); else m.ram.set(sim.area[i], at); } });
  return sim;
}
const nameAt = (m, at) => U.getName(m.bytes(at, 12));
const play = (m, note, ch, ms = 150) => { m.log = []; m.midi([[0x90 | ch, note, 100]], { quiet: ms }); const w = [...new Set(m.log.filter(([, r]) => r > 7 && r < 12).map(([, r, x]) => `${r}:${x}`))].sort().join(' '); m.log = null; m.midi([[0x80 | ch, note, 0], [0xb0 | ch, 120, 0]], { quiet: 1500 }); return w; };

for (const v of ['1.02', '3.03']) test(`OS ${v}: the tones, internal and of two cards, and the numbers of a patch`, skip, async (t) => {
  const all = [5, 8].filter((n) => existsSync(cardFile(n))), m = await unit(v, all, false), def = defOf(v), T = obj(def, 'patch'), ctx = context(); if (all.length < 2) t.diagnostic('cards missing');
  let d = T.init(); const media = byKey(T, 'media'), tone = byKey(T, 'tone'); fill(m, def); m.midi(T.toSyx(d, ctx), { quiet: 300 });
  const item = itemOf(m, 'patch', tone)[0], reads = (n, want, tries = 90) => { let l = ''; for (let i = 0; i < tries; i++) { if (i % 12 === 0) m.open(n); m.ms(i % 12 ? 23 : 40); l = m.lines()[1]; if (l.includes(want)) return true; } return l; };
  for (const c of [0, ...all]) for (let n = 0; n < U.tonesOf(c).length; n++) {
    d = d.slice(); writeParam(d, media, c); writeParam(d, tone, n); m.midi([T.sendParam(media, c, d, ctx), T.sendParam(tone, n, d, ctx)], { gap: 5, quiet: 60 }); settled(m, T, 0, d);
    assert.equal(reads(item, U.toneLabel(c, n)), true, U.toneLabel(c, n));
  }
  // timbre and rhythm set numbers: loaded from the memory, also when the number stays; named as on the display
  const P = obj(def, 'performance'), L = def._test.L; d = P.init(); m.midi(P.toSyx(d, ctx), { gap: 15, quiet: 300 });
  for (const n of [0, 77, 127]) { const p = byKey(P, 'p0_timbre'); writeParam(d, p, n); m.midi([P.sendParam(p, n, d, ctx)], { quiet: 200 }); assert.equal(nameAt(m, 0x1480), U.TONES[n]); assert.equal(reads(itemOf(m, 'performance', p)[0], `${L.placeLabel.patch(0, n).replace('I-', '')}:${U.TONES[n]}`), true); }
  m.midi([U.write(16, [0x10, 0x10, 0x1a], [5])], { quiet: 60 }); assert.equal(m.bytes(0x148f, 1)[0], 5); m.midi([P.sendParam(byKey(P, 'p0_timbre'), 127, d, ctx)], { quiet: 200 }); assert.equal(m.bytes(0x148f, 1)[0], 127);
  for (const n of [3, 1]) { const p = byKey(P, 'r_set'); writeParam(d, p, n); m.midi([P.sendParam(p, n, d, ctx)], { quiet: 300 }); assert.equal(nameAt(m, 0x1540), `Demo kit ${n + 1}`); assert.equal(reads(itemOf(m, 'performance', p)[0], `${n + 1}:Demo kit ${n + 1}`), true); }
});

test('U-220: the program maps do what the page says', skip, async () => {
  const m = await unit('1.02'), M = obj(u220, 'map'), S = obj(u220, 'system'), ctx = context(); fill(m, u220); let s = S.fromSyx([Uint8Array.from(U.write(16, [0, 0, 0], U.nib(live(m, 'system', 8))))]), d = M.init();
  const set = (k, v) => { const p = byKey(M, k); d = d.slice(); writeParam(d, p, v); m.midi(list(M.sendParam(p, v, d, ctx)), { quiet: 60 }); settled(m, M, 0, d); same(live(m, 'map', U.MAPS), d); };
  const rx = (k, v) => { const p = byKey(S, k); s = s.slice(); writeParam(s, p, v); m.midi([S.sendParam(p, v, s, ctx)], { quiet: 300 }); same(live(m, 'system', 8), s); };
  m.midi(M.toSyx(d, ctx), { gap: 15, quiet: 800 }); same(live(m, 'map', U.MAPS), d);
  const P = obj(u220, 'performance'); m.midi(P.toSyx(P.init(), ctx), { gap: 15, quiet: 300 }); const pc = (ch, n) => m.midi([[0xc0 | ch, n]], { quiet: 1200 }), ctrl = readParam(s, byKey(S, 'ctrl'));
  // part 3 on channel 3, the rhythm part on 10
  const part3 = () => m.bytes(0x1430 + U.partAt(2), 1)[0] & 127, rhythm = () => m.bytes(0x1430 + 26, 1)[0] >> 5;
  for (const map of [0, 3]) {
    rx('rxTimbre', map); set(`t${map * 128 + 9}`, 77); pc(2, 9); assert.equal(part3(), 77); set(`t${map * 128 + 9}`, 128); pc(2, 9); assert.equal(part3(), 9, 'Dir'); set(`t${map * 128 + 20}`, 129); pc(2, 20); assert.equal(part3(), 9, 'Off');
    rx('rxRhythm', map); set(`r${map * 128 + 9}`, 2); pc(9, 9); assert.equal(rhythm(), 2); set(`r${map * 128 + 30}`, 5); pc(9, 30); assert.equal(rhythm(), 2, 'Off');
    // key E2 plays what G#2 has: the same waves as that key without a map
    for (const k of [40, 44]) m.midi([U.write(16, [0x11, k, 2], [k])], { quiet: 60 }); rx('rxInst', 4); const own = play(m, 40, 9), other = play(m, 44, 9); assert.notEqual(own, other); rx('rxInst', map); set(`i${map * 128 + 40}`, 9); assert.equal(play(m, 40, 9), other); set(`i${map * 128 + 40}`, 64); assert.equal(play(m, 40, 9), own); set(`i${map * 128 + 40}`, 65); assert.equal(play(m, 40, 9), '');
  }
  rx('rxPatch', 1); set('p133', 30); pc(ctrl, 5); assert.equal(nameAt(m, 0x1430), 'Demo 31'); pc(ctrl, 6); assert.equal(nameAt(m, 0x1430), 'Demo 7'); rx('rxPatch', 5); pc(ctrl, 9); assert.equal(nameAt(m, 0x1430), 'Demo 7');
});

test('U-20: chords, what the keys send', skip, async () => {
  const m = await unit('3.03'), C = obj(u20, 'chord'), K = obj(u20, 'keyboard'), ctx = context(); fill(m, u20);
  for (const n of [0, 1]) {
    C.target.set(String(n)); let d = random(C); m.midi(C.toSyx(d, ctx), { gap: 15, quiet: 400 }); same(live(m, 'chord', U.CHORD, n), d);
    for (const p of C.params.filter((_, i) => i % 7 === 0)) { const y = values(p)[1 + rnd(97)]; writeParam(d, p, y); const out = C.sendParam(p, y, d, ctx); m.midi(out, { gap: 3, quiet: 60 }); settled(m, C, n, d); same(live(m, 'chord', U.CHORD, n), d, `${p.key} ${y}`); }
    const e = C.nameField.set(d, 'My chord'); m.midi([C.nameField.send(e, ctx)], { quiet: 100 }); same(live(m, 'chord', U.CHORD, n), e);
  }
  C.target.set('0'); const c = C.init(); [[4, [-8, 7, 11]], [0, [0, 4, 7]]].forEach(([k, s]) => s.forEach((x, i) => writeParam(c, byKey(C, `n${k}_${i}`), x))); m.midi(C.toSyx(c, ctx), { gap: 15, quiet: 300 });
  // the keyboard with chord 1 on: the notes of the key's own list, from the C of the octave played
  let k = K.init(); for (const [f, y] of [['txCh', 4], ['arpCh', 17], ['chordOn', 1], ['chTrig1', 0], ['vSens', 127]]) writeParam(k, byKey(K, f), y); m.midi(K.toSyx(k, ctx), { gap: 15, quiet: 400 }); same(live(m, 'keyboard', U.KEYBOARD), k);
  const key = (note, on) => { m.out = []; m.event(note | (on ? 0x80 : 0), on ? 100 : 0); m.ms(150); const o = m.out.filter((b) => b !== 0xfe), notes = []; let i = 0; while (i < o.length) { if (o[i] & 0x80) i++; if (o[i + 1]) notes.push(o[i]); i += 2; } return notes; };
  const got = key(KEY0 + 12 + 4, true); key(KEY0 + 16, false); assert.deepEqual(got.map((n) => n % 12).sort((a, b) => a - b), [4, 7, 11]); assert.deepEqual([...got].sort((a, b) => a - b).map((n, _, l) => n - l[0]), [0, 15, 19]);
});
const KEY0 = 0;
