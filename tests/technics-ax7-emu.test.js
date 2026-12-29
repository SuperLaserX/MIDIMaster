// The Technics SX-AX7, AX5 and AX3 editors against the units' own program in the emulator (tools/technics/ax7_machine.mjs): everything the editors
// send arrives at the program's MIDI input, and what the program then sends or holds is compared. Skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const at = new URL('../tools/technics/ax7_machine.mjs', import.meta.url), tool = existsSync(at) ? await import(at) : null, skip = tool?.haveRom() ? false : 'needs re/other/technics-ax7';
const defs = { ax7: (await import('../js/devices/defs/technics-ax7.js')).default, ax5: (await import('../js/devices/defs/technics-ax5.js')).default, ax3: (await import('../js/devices/defs/technics-ax3.js')).default };
const S = await import('../js/devices/defs/technics-ax7-sequence.js'), F = await import('../js/devices/defs/technics-ax7-format.js'), { readParam, writeParam } = await import('../js/core/model/memmap.js');
const upTo = (n) => Array.from({ length: n }, (_, i) => i), of = (d, k) => d.objects.find((o) => o.key === k), by = (o, k) => o.params.find((p) => p.key === k);
const STRAP = { ax7: 4, ax5: 2, ax3: 1 }, PARTS = { solo: 0x600, poly: 0x602, bass: 0x606 };
/** Panel switches of the emulated matrix: function mode, the MIDI data page, its button for the dump of all data. */
const SWITCH = { ax7: [[0x21, 1], [0x2a, 3], [0x29, 5]], ax3: [[8, 0], [7, 3], [0xa, 5]] }; SWITCH.ax5 = SWITCH.ax7;

function boot(key) {
  const m = new tool.Ax7({ model: STRAP[key] }), def = defs[key], [mode, page, all] = SWITCH[key], data = {}, ctx = () => ({ channel: 0, data }); m.ms(2500);
  const u = {
    m, def, md: def._test.md, ctx, isOpen: () => m.work[0x271] === 0x7c,
    open() { for (let i = 0; i < 4 && !u.isOpen(); i++) { if (!(m.work[0x271] & 0x40)) m.press(...mode); m.press(...page); } assert.ok(u.isOpen(), 'the MIDI data page'); },
    close() { m.press(...page); m.press(...mode); m.ms(100); assert.ok(!u.isOpen()); },
    /** Out of the function mode, the rhythm stopped. */
    leave() { if (u.isOpen()) m.press(...page); for (let i = 0; i < 3 && m.work[0x60b] & 0x80; i++) m.press(...mode); m.ms(300); assert.equal(m.work[0x60b] & 0x80, 0); },
    send(out) { for (const x of Array.isArray(out[0]) ? out : [out]) m.midi(x, { after: Math.max(20, def.gapAfter(x)) }); },
    dump() {
      u.open(); m.sent.length = 0; m.press(...all); m.ms(2000); if (!m.sent.includes(0xf0)) m.press(...all); let done = false; // (the button is on after a dump: the first press then only switches it off)
      for (let t = 0; t < 120 && !done; t++) { m.ms(500); done = m.sent.slice(-300).join().includes('240,80,124'); }
      const out = []; let c = null; for (const b of m.sent) { if (b >= 0xf8) continue; if (b === 0xf0) c = [b]; else if (c) { c.push(b); if (b === 0xf7) { out.push(c); c = null; } } } return out;
    },
    read: () => F.collect(u.md, u.dump()),
  };
  return u;
}
const units = {}, unit = (k) => (units[k] ??= boot(k));
let seed = 11; const dice = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 12) % n;
/** Legal data of an object with every setting at random, except those named. */
const shuffled = (o, base, but = /^$/) => { const d = Uint8Array.from(base); for (const p of o.params) { if (p.readOnly || but.test(p.key)) continue; const list = p.dynamic?.(d)?.options ?? p.options, n = list ? list[dice(list.length)][0] : p.min + dice(p.max - p.min + 1); writeParam(d, p, n); } return d; };

for (const key of ['ax7', 'ax5', 'ax3']) {
  test(`${key}: the dump of the unit is read whole, and built again byte for byte`, { skip }, () => {
    const u = unit(key), msgs = u.dump(), c = F.collect(u.md, msgs), { md, def } = u; assert.ok(c.ended && msgs.every((m) => def.recognise(m))); assert.deepEqual(['solo', 'poly', 'bass'].map((g) => c.sounds[g].size), Object.values(md.users)); assert.equal(c.rhythms.size, md.rhythms);
    assert.equal(!!c.allMemories, md.memories); assert.ok(c.panel && F.isSequencer(md, c.sequencer)); const mine = new Set(def.libraryItems(msgs).flatMap((x) => x.msgs).map(String)), other = msgs.filter((m) => m.length > 6 && !mine.has(String(m))); if (!other.length) return; assert.deepEqual(other.map((m) => m[5]), [1]); // the panel: what it does now goes out as 0
    const { half } = F.parse(md, other[0]), was = upTo(64).map((i) => half[2 * i] | ((half[2 * i + 1] & 15) << 4)); assert.deepEqual(upTo(64).filter((i) => was[i] !== c.panel[i]).filter((i) => ![0x0b, 0x0e].includes(i)), []);
  });

  test(`${key}: sounds go into their places, play at once and are selected`, { skip }, () => {
    const u = unit(key), { m, def, md, ctx } = u, want = []; u.open();
    for (const g of ['solo', 'poly', 'bass']) {
      const o = of(def, g), users = md.users[g], d = shuffled(o, o.init()); u.send(o.sendAll.build(d, ctx())); m.ms(100); assert.equal(m.work[PARTS[g]], md.codes[g][users - 1], `${g} selected`); want.push([g, users - 1, d]);
      if (users > 1) { const e = shuffled(o, o.init()); u.send(o.slots.store(0, users - 2, ctx(), e)); want.push([g, users - 2, e]); }
      for (const [b, i] of [[1, 0], [1, o.slots.count(1) - 1], [0, 0], [0, users - 1]]) { u.send(o.slots.recall(b, i, ctx())); m.ms(60); assert.equal(m.work[PARTS[g]], md.codes[g][b ? users + i : i], `${g} ${b} ${i}`); }
    }
    const c = u.read(); for (const [g, n, d] of want) {
      const got = c.sounds[g].get(n), o = of(def, g); assert.ok(got); for (const p of o.params) { const a = readParam(got, p), b = readParam(d, p); assert.equal(a, b, `${g} ${p.key}`); }
    }
  });

  test(`${key}: the settings, memories, rhythms and the sequencer come back as sent`, { skip }, () => {
    const u = unit(key), { def, md, ctx } = u, before = u.read(), panel = of(def, 'panel'), p = shuffled(panel, before.panel, /^keys|^midi.*Channel$/); for (const [k, v] of [['Solo', 8], ['Accomp', 9], ['Drums', 0]]) writeParam(p, by(panel, `midi${k}Channel`), v); // four change: Poly gives way to Drums
    u.send(panel.sendAll.build(p, ctx()));
    const mem = md.memories ? shuffled(of(def, 'memories'), before.allMemories, /keys/) : null; if (mem) u.send(of(def, 'memories').sendAll.build(mem, ctx()));
    const rh = md.rhythms ? shuffled(of(def, 'rhythm'), before.rhythms.get(0)) : null; if (rh) { u.send(of(def, 'rhythm').slots.store(0, 1, ctx(), rh)); u.send(of(def, 'rhythm').sendAll.build(rh, ctx())); }
    const seq = Uint8Array.from(before.sequencer); seq[100] = 0x35; seq[seq.length - 9] = 0x47; u.send(of(def, 'sequencer').sendAll.build(seq, ctx())); const c = u.read();
    for (const q of panel.params) if (!/^keys|rhythm$|^foot2$/.test(q.key)) assert.equal(readParam(c.panel, q), readParam(p, q), q.key);
    if (mem) assert.deepEqual(c.allMemories, mem); if (rh) for (const n of [1, md.rhythms - 1]) assert.deepEqual(c.rhythms.get(n), rh); assert.deepEqual(c.sequencer, seq);
    u.send(panel.sendAll.build(before.panel, ctx())); assert.equal(F.channelOf(u.read().panel, 0), 3);
  });
}

test('ax7: the page has to be open, protection refuses, wrong messages change nothing', { skip }, () => {
  const u = unit('ax7'), { m, def, ctx, md } = u, solo = of(def, 'solo'), at20 = 0xb380 + 32 * 20, held = () => m.peek(at20, 32).join(), d = solo.init(); d[0] = 9; const [msg] = solo.slots.store(0, 20, ctx(), d); u.open(); const was = held();
  for (const [i, x] of [[1, 16], [2, 16], [3, 1], [5, 2], [7, 2]]) { const bad = [...msg]; bad[i] ^= x; bad[73] ^= x; u.send(bad); assert.equal(held(), was, `byte ${i}`); }
  const far = [...msg]; far[8] = 40; far[73] ^= 20 ^ 40; u.send(far); assert.equal(held(), was, 'a place out of range'); u.close(); u.send(msg); assert.equal(held(), was, 'page closed'); u.open();
  m.work[0x62d] |= 2; u.send(msg); assert.equal(held(), was, 'protected'); units.ax7 = null;
  const v = unit('ax7'); v.open(); assert.equal(v.md, md); v.send(solo.slots.store(0, 20, v.ctx(), d)); assert.equal(v.m.peek(at20, 1)[0], 9);
});

test('ax7: Live on the selected sound changes what plays', { skip }, () => {
  const u = unit('ax7'), { m, def, ctx } = u, poly = of(def, 'poly'), d = poly.init(); u.open(); u.send(poly.sendAll.build(d, ctx())); m.ms(100); const copies = () => { const w = m.peek(0xc100, 0x200), out = []; for (let i = 0; i + 31 < w.length; i++) if (w.slice(i, i + 9).join() === [...d.slice(0, 9)].join()) out.push(i); return out; };
  assert.ok(copies().length); for (const [k, v] of [['lowSource', 7], ['attackVariation', 4], ['highSource', 13]]) { writeParam(d, by(poly, k), v); u.send(poly.slots.store(0, 31, ctx(), d)); m.ms(60); assert.ok(copies().length, k); }
});

test('ax7: the steps of a rhythm play as the grid shows them', { skip }, () => {
  const u = unit('ax7'), { def, ctx, md } = u, rhythm = of(def, 'rhythm'), d = rhythm.init(), put = (k, v) => writeParam(d, by(rhythm, k), v); units.ax7 = null; const m = u.m;
  upTo(8).forEach((i) => { put(`d1.Note${4 * i + 1}`, 36 + i); put(`d1.Level${4 * i + 1}`, 2 + i); put(`c1.Note${4 * i + 1}`, 60 + i); put(`c1.Level${4 * i + 1}`, 10); put(`b.Note${4 * i + 1}`, 40 + i); put(`b.Level${4 * i + 1}`, 9); }); put('beatsA', 3);
  const v = boot('ax7'); m.ms(1); v.m.main.set(d, 0x40 + 0x220 * (md.rhythms - 1)); v.send(rhythm.slots.recall(0, md.rhythms - 1, ctx())); v.m.work[0x609] = 0xa0; v.m.midi([0x90, 48, 100, 52, 100, 55, 100]); // a C chord at the left of the keyboard
  const hits = [], chord = []; for (let i = 0; i < 2400; i++) { v.m.ms(4); const w = v.m.peek(0xc5e0, 32); if (w[0] && w[0] !== hits.at(-1)?.[0]) hits.push([w[0], w[4]]); if (w[17] && w[17] !== chord.at(-1)) chord.push(w[17]); }
  const k = hits.findIndex(([n]) => n === 0x80 + 36), heard = hits.slice(k, k + 8).map(([n, l]) => [n & 127, (l & 127) >> 3]); // part 1 has three beats: its fourth never plays
  assert.deepEqual(heard, [36, 37, 38, 40, 41, 42, 43, 36].map((n) => [n, n - 34])); const c = chord.indexOf(0x80 + 60); assert.deepEqual(chord.slice(c, c + 7).map((n) => n & 127), [60, 61, 62, 64, 65, 66, 67]);
});

/** The switches of the tracks (function mode, then twice for a recording) and where the program keeps each track. Its places from A000 on lie in the
 *  second memory up to DFFF and after that in the first one. */
const TRACK_SWITCH = [7, 6, 5, 4, 3], TRACK_AT = [0x99c0, 0xaac0, 0xdc80, 0xd200, 0xee00], trackBytes = (m, a, n) => Uint8Array.from({ length: n }, (_, i) => { const x = a + i; return x >= 0xa000 && x < 0xe000 ? m.alt[(x - 0x2000) & 0x3fff] : m.main[x & 0x3fff]; });
const played = (m) => { m.work[0x626] |= 4; m.midi([0xfc]); m.ms(300); m.sent.length = 0; m.midi([0xfa], { after: 0 }); const out = []; return (ms) => { for (let t = 0; t < ms; t += 5) { m.ms(5); for (const b of m.sent.splice(0)) if (b < 0xf8) out.push([t, b]); } return out; }; };
/** Notes on of a stream of [ms, byte]. */
const notesOn = (stream) => { const out = []; let status = 0, args = []; for (const [t, b] of stream) { if (b & 0x80) { status = b; args = []; continue; } args.push(b); if (args.length < ((status & 0xe0) === 0xc0 ? 1 : 2)) continue; if (status >> 4 === 9 && args[1]) out.push({ t, channel: status & 15, note: args[0], vel: args[1] }); args = []; } return out; };

test('ax7: tempo, split point, chord modes, chord memory, variations and synchro start do what they say', { skip }, () => {
  const rom = tool && new tool.Ax7({ model: 4 }).rom, panel = of(defs.ax7, 'panel'), tempo = by(panel, 'tempo'); assert.equal(tempo.options.length, 126);
  for (const [v, text] of tempo.options) { const us = rom[0x5cbc + v] | (rom[0x5cbd + v] << 8); assert.ok(Math.abs(us - 60e6 / 96 / Number(text)) < 1.01, `${v} ${text} ${us}`); }
  const set = (o) => { const v = boot('ax7'); v.open(); const d = v.read().panel; for (const [k, x] of Object.entries({ keysSolo: 1, keysPoly: 0, keysAccomp: 1, keysBass: 0, ...o })) writeParam(d, by(panel, k), x); v.open(); v.send(panel.sendAll.build(d, v.ctx())); v.leave(); return v.m; };
  const run = (m) => m.work[0x291] & 4;
  { const m = set({ tempo: 0x64, chordMode: 2, chordMemory: 1, rhythmVariation: 0x40, split: 3, synchroStart: 1 }); assert.deepEqual([m.work[0x613], m.work[0x60c], m.work[0x60a] & 3], [0x64, 0x46, 3]); assert.equal(run(m), 0); m.midi([0x90, 48, 100, 52, 100, 55, 100], { after: 200 }); assert.ok(run(m), 'a chord starts it'); }
  { const m = set({ synchroStart: 0 }); m.midi([0x90, 48, 100, 52, 100, 55, 100], { after: 200 }); assert.equal(run(m), 0); }
});

test('ax7: a recording of the unit is read as played, and written back byte for byte', { skip }, () => {
  for (const t of F.upTo(5)) {
    const v = boot('ax7'), { m } = v, sw = TRACK_SWITCH[t], size = v.md.sequencer.find(([n]) => n === t + 1)[1]; m.press(0x21, 1); m.press(0x22, sw); m.press(0x22, sw); m.ms(200); const low = t === 3 ? 12 : 0;
    m.midi([0x90, 60, 100], { after: 300 }); m.midi([0x90, 60, 0], { after: 200 }); m.midi([0xc0, 5], { after: 50 }); m.midi([0xb0, 1, 50], { after: 50 }); m.an[2] = 0x20; m.ms(100); m.an[2] = 0x80; m.midi([0x90, 64, 50], { after: 300 }); m.midi([0x90, 64, 0], { after: 3000 }); m.midi([0x90, 67, 127], { after: 200 }); m.midi([0x90, 67, 0], { after: 200 }); m.press(0x22, sw); m.ms(500);
    const raw = trackBytes(m, TRACK_AT[t], size), items = S.readItems(raw), ev = S.toEvents(items), notes = ev.filter((e) => e.note !== undefined); assert.deepEqual(notes.map((e) => [e.note + low, e.vel]), [[60, 100], [64, 50], [67, 127]], `track ${t}`);
    const beat = (ms) => Math.round((ms / 625) * 96), near = (a, b) => Math.abs(a - b) < 14; assert.ok(near(notes[0].gate, beat(300)) && near(notes[2].tick - notes[1].tick, beat(3310)), JSON.stringify(notes)); assert.deepEqual(S.writeItems(items, size), raw); assert.deepEqual(S.toItems(ev, ev), items);
    const list = S.trackSettings(v.md), words = ev.filter((e) => e.bytes).map((e) => S.wordsFor(list, e.bytes)); if (t === 1) assert.ok(words.includes('Poly sound: User 6') && words.includes('Modulation 50'), words.join()); if (t < 4) assert.ok(words.some((w) => /^Pitch bend [1-9]/.test(w)), words.join());
  }
});

for (const key of ['ax7', 'ax5', 'ax3']) test(`${key}: edited tracks are kept, dumped unchanged and played with their notes, times, settings and rhythm`, { skip }, () => {
  const v = boot(key), { m, md, def, ctx } = v, seq = of(def, 'sequencer'), list = S.trackSettings(md), tracks = S.tracksOf(md); let d = seq.init(); const want = [], set = list.filter((x) => !['synchroStart', 'userRhythm', 'chordMode'].includes(x.key)).map((x) => [x, x.options[x.key === 'rhythm' ? 13 : Math.min(3, x.options.length - 1)][0]]);
  for (const { key: t } of tracks) {
    const notes = [[0, 60 + t, 100], [48, 64 + t, 30], [480, 55 + t, 127], [960, 71 + t, 77]].map(([tick, note, vel]) => ({ tick: tick + 5 * t, note, vel, gate: 40, flag: t === 2 ? 0 : 128 })); want.push(...notes.map((e) => ({ ...e, t })));
const more = t === 4 ? set.map((x, i) => ({ tick: 600 + 6 * i, bytes: S.settingBytes(...x) })) : []; const next = S.withTrack(md, d, t, S.toItems([...S.headOf(t), ...notes, ...more])); assert.ok(next); d = next;
  }
  v.open(); v.send(seq.sendAll.build(d, ctx())); assert.deepEqual(v.read().sequencer, d); v.leave();
  if (key === 'ax3') m.work[0x60b] |= tracks.reduce((a, t) => a | 1 << t.key, 0); else for (const t of tracks) m.press(0x22, TRACK_SWITCH[t.key]); // the track buttons (those of the AX3 are not known: the bits they set)
  const all = notesOn(played(m)(7500)), chan = (t) => F.channelOf(F.initPanel(md), t);
  for (const { t, note, vel, tick } of want) { const hit = all.find((x) => x.channel === chan(t) && x.note === note); assert.ok(hit, `track ${t} note ${note} ${JSON.stringify(all.slice(0, 20))}`); assert.equal(hit.vel, vel); assert.ok(Math.abs(hit.t - (tick / 96) * 625) < 60, `${t} ${note} at ${hit.t}`); }
  assert.equal(all.length, want.length); const now = m.work.slice(0x600, 0x640); assert.deepEqual(set.filter(([x, n]) => x.get(now) !== n).map(([x, n]) => `${x.label} ${n} ${x.get(now)}`), []); assert.ok(set.length > 15);
  const starts = by(seq, `starts${tracks[0].key + 1}`), e = Uint8Array.from(d); assert.equal(m.work[0x291] & 4, 0); writeParam(e, starts, 1); m.midi([0xfc]); v.open(); v.send(seq.sendAll.build(e, ctx())); assert.deepEqual(v.read().sequencer, e); v.leave(); played(m)(500); assert.ok(m.work[0x291] & 4, 'the rhythm starts with the track');
});
