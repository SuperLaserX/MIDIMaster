// Korg DDD-1: the editor against the unit's own program (Korg_DDD-1_OS-27C256 on the emulated board, tools/korg/ddd).
// What the unit sends is read, what the editor sends is loaded by the unit's own code, and the unit's own pages show it.
// Skips without the program (re/ is not in the repository). Against the simulated unit: korg-ddd1.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const TOOL = '../tools/korg/ddd/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have('ddd1') };
const { default: def } = await import('../js/devices/defs/korg-ddd1.js');
const M = await import('../js/devices/defs/korg-ddd-memory.js');
const S = await import('../js/devices/defs/korg-ddd-model.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const T = def._test, { groove, L } = T, u8 = (x) => Uint8Array.from(x), hex = (b) => Buffer.from(b).toString('hex'), pp = (n, w = 2) => String(n).padStart(w, '0');

/** The editor with the emulated unit `u` on its port. */
function bench(u, { cable = null, ask = () => true } = {}) {
  const asked = [], said = [], busy = [], events = {};
  const g = {
    def, connected: true, entry: { model: 'DDD-1' }, objectData: {}, loadedKeys: new Set(), client: K.clientOf(u, def, { cable, name: 'DDD-1' }),
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy(_n, t) { if (t && t !== busy.at(-1)) busy.push(t); }, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, get data() { return g.objectData.memory; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push([title, text]); return ask(title, text); }, refresh() {} };
  return { g, api, u, asked, said, busy, st: M.stateOf(g), client: g.client };
}
const unit = (o) => new K.Unit('ddd1', o).midiPage();
const memoryOf = (u) => M.parseMemory(M.decodeDump(unit({ nv: u.nv() }).ask(M.dumpRequest(L)), L), L);
/** A memory with patterns and a song, for the checks that need one that is not empty (our own data). */
function someMemory() {
  const m = M.emptyMemory(L, T.settings.init().length ? Array.from({ length: L.sets }, (_, s) => T.settings.init().subarray(96 * s, 96 * s + 96)) : null);
  for (let i = 0; i < 30; i++) m.patterns[i * 3] = M.encodePattern({ bars: 2, num: 4, den: 4, swing: 4, flam: 6, name: `P${i}`, hits: Array.from({ length: 40 + i }, (_, k) => ({ tick: k * 4, key: [15, 6, 0, 9][k % 4], dyn: 15, tune: k % 3 ? 0 : -5, decay: 15 })) });
  m.songs[2] = M.encodeSong({ name: 'A song', tempo: 97, set: 3, parts: [{ pattern: 3 }, { pattern: 6, repeat: { from: 1, times: 2 } }] }, L);
  return m;
}
const dumpOf = (m) => M.encodeDump(M.buildMemory(m, L), L);

test('DDD-1 (emulated): system exclusive only on DATA TRANSFER, MIDI; the dump is its memory, byte for byte', opt, () => {
  const u = new K.Unit('ddd1');
  assert.deepEqual(u.ask(M.identityRequest()), []); assert.deepEqual(u.ask(M.dumpRequest(L)), []); // PTN SELECT shows
  u.midiPage(); assert.match(u.text(), /DATA TRANSFER\s+\|\s+\*MIDI\*/);
  assert.equal(hex(u.ask(M.identityRequest())[0]), 'f0423012f7');
  // the dump, with the times: the pauses the unit leaves are the pauses the editor leaves when it sends (def.gapAfter)
  const b = u.b, t = []; b.sent(); b.wire(M.dumpRequest(L));
  for (let ms = 0, n = b.tx.length, idle = 0; idle < 2000; ms += 0.25) { b.run(0.25); if (b.tx.length !== n) { for (let i = n; i < b.tx.length; i++) t.push([ms, b.tx[i]]); n = b.tx.length; idle = 0; } else idle += 0.25; }
  const starts = t.filter((x) => x[1] === 0xf0), ends = t.filter((x) => x[1] === 0xf7), gaps = starts.slice(1).map((s, i) => s[0] - ends[i][0]);
  const msgs = K.split(u8(t.map((x) => x[1]).filter((x) => x < 0xf8)));
  assert.equal(msgs.length, 106); assert.deepEqual(msgs.map((x) => M.kindOf(x, L)), ['start', ...Array(104).fill('data'), 'end']); assert.match(u.text(), /MIDI SAVE\s+\|\s+Finish\./);
  assert.ok(gaps[0] > 200 && gaps[0] <= 250, `after the start block ${gaps[0]} ms`); assert.ok(gaps.slice(1).every((x) => x > 30 && x <= 40), `between blocks ${Math.min(...gaps.slice(1))}-${Math.max(...gaps.slice(1))} ms`);
  assert.ok(t.at(-1)[0] - t[0][0] < 6000); assert.equal(def.fullDump[0].seconds, 6); assert.ok(def.fullDump[0].expect(msgs)); assert.equal(hex(def.fullDump[0].bytes()), hex(M.dumpRequest(L)));
  const image = M.decodeDump(msgs, L), m = M.parseMemory(image, L);
  assert.equal(K.memoryDiff(u, image, L), 0); assert.equal(K.memoryDiff(u, M.buildMemory(m, L), L), 0);
  assert.deepEqual(M.encodeDump(image, L).map(hex), msgs.map(hex));
  assert.equal(u.word(L.freeAt), M.freeBytes(m, L)); assert.equal(m.patterns.filter((r) => !M.isEmptyPattern(r)).length, 0); assert.equal(m.songs.filter((r) => !M.isEmptySong(r)).length, 0);
  // the names the unit gives its empty patterns and songs are the ones the editor gives
  m.patterns.forEach((r, i) => assert.equal(hex(r), hex(M.emptyPattern(i)), `pattern ${i}`)); m.songs.forEach((r, i) => assert.equal(hex(r), hex(M.emptySong(i, L)), `song ${i}`));
  assert.deepEqual(def.libraryItems(msgs).map((x) => [x.label, x.name]), [['Whole memory', '0 patterns, 0 songs'], ['Instrument settings', '']]);
  assert.deepEqual([...new Set(msgs.map(def.describe))], ['DDD-1 dump, start block', 'DDD-1 dump, data block', 'DDD-1 dump, end block']);
  // the notes of the keys after a reset, in the unit's own table, are the ones the editor plays
  assert.deepEqual([...u.ram(0x8712, 16)].map((n, i) => (T.T.keys[i] === ' ' ? 0 : n)), T.T.notes);
});

test('DDD-1 (emulated): what is recorded on the panel is what the editor reads', opt, async () => {
  const u = new K.Unit('ddd1'); u.strength(255);
  const rec = () => { u.hold('REC'); u.key('STOP'); u.release('REC'); };
  // P00: 2 bars by step recording (a key puts its hit on the step and goes one on; +1 and -1 go a step on and back)
  u.key('F3', '0', '2'); rec(); u.key('K', 'YES', 'A'); for (let i = 0; i < 15; i++) u.key('YES'); u.key('B', 'YES', 'C', 'NO', 'NO', 'NO', 'D'); u.hold('FLAM'); u.key('H'); u.release('FLAM'); rec(); u.run(300);
  // P03 in 3/8
  u.key('F1', '0', '3', 'F2', '0', '3', 'CURSOR', '3'); rec(); u.key('I', 'J'); rec(); u.run(300);
  // song 0: P05, P07, back to part 1 two more times, P08, tempo up by 10, song 3
  u.key('MODE3', 'F2', '0', '5', 'YES', '0', '7', 'F3', '0', '0', '1', '0', '2', 'YES', '0', '8', 'F4', '1', '0', 'YES', 'LEFT', '3', 'YES', 'F1');
  // instrument setting I=0, key A: the next instrument, its output assign by the slider
  u.key('MODE4', 'F7', 'A', 'YES', 'F6'); u.slider(10); u.slider(90); u.key('A'); const shown = u.lcd()[0];
  u.midiPage();
  const x = bench(u); await T.readMemory(x.api);
  assert.equal(K.memoryDiff(u, x.g.objectData.memory, L), 0);
  const key = (c) => T.T.notes[T.T.keys.indexOf(c)], at = (p, c) => p.events.filter((e) => e.note === key(c)).map((e) => e.tick);
  const p0 = groove.patterns.open(x.api, 'P', 0);
  assert.deepEqual([p0.length, p0.timeSig, p0.events.length], [192, [4, 4], 6]);
  assert.deepEqual([at(p0, 'K'), at(p0, 'A'), at(p0, 'B'), at(p0, 'D'), at(p0, 'H'), at(p0, 'C')], [[0], [12], [108], [108], [114], [120]]);
  assert.deepEqual(p0.events.map((e) => [e.vel, e.tune, e.decay, e.flam]).filter((e, i, l) => l.findIndex((o) => String(o) === String(e)) === i), [[127, 0, 15, 0], [127, 0, 15, 1]]); assert.equal(p0.events.find((e) => e.flam).note, key('H'));
  const p3 = groove.patterns.open(x.api, 'P', 3); assert.deepEqual([p3.length, p3.timeSig, at(p3, 'I'), at(p3, 'J')], [36, [3, 8], [0], [6]]);
  const song = groove.songs.open(x.api, 0);
  assert.deepEqual(song.steps, [{ pattern: 5, repFrom: 0, times: 1, tempoBy: 0 }, { pattern: 7, repFrom: 1, times: 2, tempoBy: 0 }, { pattern: 8, repFrom: 0, times: 1, tempoBy: 10 }, { pattern: S.SONG_PART + 3, repFrom: 0, times: 1, tempoBy: 0 }]);
  // the key's setting as the unit's page shows it
  const sets = x.g.objectData.settings, param = (k) => T.settings.params.find((p) => p.key === k), text = (k) => { const p = param(k), v = readParam(sets, p); return p.options ? p.options.find((o) => o[0] === v)[1] : v; };
  assert.match(shown, new RegExp(`^A=\\s*${text('s0.A.inst').slice(4)}\\s+O=\\s*${text('s0.A.out')}\\s*$`)); assert.equal(text('s0.A.inst'), 'I02 TOM 2');
  // every pattern and song of the unit comes out of the editor's own writer the same
  const m = M.parseMemory(x.g.objectData.memory, L);
  m.patterns.forEach((r, i) => { assert.equal(hex(M.encodePattern(M.decodePattern(r))), hex(r), `pattern ${i}`); assert.equal(hex(S.patternBytes(T.T, S.patternModel(T.T, r), i).data), hex(r), `pattern ${i} by its model`); });
  m.songs.forEach((r, i) => { assert.equal(hex(M.encodeSong(M.decodeSong(r), L)), hex(r), `song ${i}`); assert.equal(hex(S.songBytes(T.T, S.songModel(r), r)), hex(r), `song ${i} by its model`); });
});

test('DDD-1 (emulated): the editor sends its changes; the unit loads them and shows every value on its own pages', opt, async () => {
  const u = unit(), x = bench(u); await T.readMemory(x.api);
  const key = (c) => T.T.notes[T.T.keys.indexOf(c)], ev = (tick, c, vel, more = {}) => ({ part: 'R', tick, note: key(c), vel, ...more });
  // patterns of every kind of time signature, with a name, bars, swing and flam
  const pats = [[7, 'Seven/8', [7, 8], 2, 4, 6], [12, 'One/4', [1, 4], 99, 9, 0], [40, 'Sixteen', [16, 16], 3, 0, 9], [99, 'Sixty4', [64, 32], 1, 1, 1], [0, 'Four', [4, 4], 4, 0, 3]];
  for (const [i, name, sig, bars, swing, flam] of pats) {
    const bar = M.sigOf(M.sigByte(...sig)).bar;
    groove.patterns.keep(x.api, 'P', i, { name, timeSig: sig, length: bars * bar, swingValue: swing, flamValue: flam, events: [ev(0, 'H', 127), ev(bar - 1, 'I', 79, { tune: -5, decay: 7 }), ev(bars * bar - 1, 'K', 31, { flam: 1 }), ev(Math.floor(bar / 2), 'A', 127, { tune: 12 })] });
  }
  const steps = [{ pattern: 7 }, { pattern: 0, repFrom: 1, times: 3, tempoBy: -12 }, { pattern: S.SONG_PART + 1 }, { pattern: 99, tempoBy: 99 }, { pattern: 5, repFrom: 2, times: 99 }];
  groove.songs.keep(x.api, 2, { name: 'My song', tempo: 97, set: 3, steps });
  // instrument setting I=2: every key with its own values in every column; I=5: the other instruments and outputs
  const sets = u8(x.g.objectData.settings), param = (k) => T.settings.params.find((p) => p.key === k), put = (k, v) => writeParam(sets, param(k), v), outs = T.T.outputs.map((o) => o[0]);
  const want = (s, j) => (s === 2 ? { inst: j, mode: j % 3, tune: 5 + 9 * j, decay: j, level: 15 - j, out: outs[j % outs.length], touch: j % 10 } : { inst: 5 + j, mode: (j + 1) % 3, tune: 127 - j, decay: 15 - j, level: j, out: outs[(j + 7) % outs.length], touch: 9 - (j % 10) });
  for (const s of [2, 5]) [...S.LETTERS].forEach((c, j) => { for (const [col, v] of Object.entries(want(s, j))) put(`s${s}.${c}.${col}`, v); });
  x.g.setObjectData('settings', sets);
  assert.deepEqual(T.pending(x.api).map((i) => i.label), ['PTN00', 'PTN07', 'PTN12', 'PTN40', 'PTN99', 'SONG2', 'Instrument settings']);
  assert.deepEqual(await T.sendChanges(x.api), []); assert.match(x.said.at(-1), /read back: the same/); assert.equal(T.pending(x.api).length, 0);
  assert.deepEqual(x.busy, ['Reading the DDD-1', 'Sending to the DDD-1: do not touch it', 'Reading the DDD-1 again']);
  assert.match(u.text(), /MIDI SAVE\s+\|\s+Finish\./); assert.equal(K.memoryDiff(u, x.g.objectData.memory, L), 0);
  assert.ok(x.client.ms < 27000, `the first read, and the send with its two reads: ${Math.round(x.client.ms)} ms`);
  // ---- the unit's own pages
  const line = (...keys) => { u.key(...keys); return u.text(); };
  for (const [i, name, sig, bars, swing, flam] of pats) {
    const n = pp(i), d = [...n];
    assert.match(line('MODE1', 'F1', ...d), new RegExp(`PTN SELECT.*\\| P${n}-01 :${name.padEnd(8)}`), `PTN${n}`);
    assert.match(line('F2'), new RegExp(`TIME SIGNATURE\\s+\\| PTN${n};\\s+${pp(sig[0])}/${sig[1]}\\s`), `PTN${n} time signature`);
    assert.match(line('F3'), new RegExp(`NUMBER OF BARS\\s+\\| PTN${n};\\s+BAR${pp(bars)}\\s`), `PTN${n} bars`);
    assert.match(line('F5'), new RegExp(`\\| FLAM ;PTN${n} = ${flam}\\s`), `PTN${n} flam`);
    assert.match(line('MODE2', 'F2'), new RegExp(`SWING VALUE\\s+\\| PTN${n} = ${swing}\\s`), `PTN${n} swing`);
  }
  assert.match(line('MODE3', 'F1', '2'), /SONG SELECT {2}I=3 \| S2-0001:My song /);
  assert.match(line('F7'), /TEMPO.*= 097/);
  // SONG CREATE steps through every part, its repeat and its tempo change
  const pages = steps.flatMap((p, k) => { const n = `PART${pp(k + 1, 3)}`; return [`${n}= ${p.pattern < S.SONG_PART ? `PTN${pp(p.pattern)}` : `SONG${p.pattern - S.SONG_PART}`}`, ...(p.repFrom ? [`${n}<TO${pp(p.repFrom, 3)}x${pp(p.times)}`] : []), ...(p.tempoBy ? [`${n}<${p.tempoBy < 0 ? 'DOWN' : ' UP '} ${pp(Math.abs(p.tempoBy))}`] : [])]; });
  assert.equal(pages.length, 9);
  pages.forEach((want, k) => { const t = line(k ? 'YES' : 'F2'); assert.equal(t.split(' | ')[1].trimEnd(), want, `song page ${k + 1}`); assert.match(t, /^CREATE2 My song /); });
  u.key('F1'); u.strength(200);
  // a key's line on each page: INST ASSIGN (its instrument, the instrument's number, the assign mode), TOTAL TUNE, TOTAL DECAY, OUTPUT LEVEL, OUTPUT ASSIGN, TOUCH SENSE
  const col = { F7: (w, o) => `${o('inst').slice(4)}|${o('inst').slice(0, 3)} ${o('mode')[0]}`, F3: (w) => `T=${pp(w.tune, 3)}`, F4: (w) => `D=${pp(w.decay)}`, F5: (w) => `L=${pp(w.level)}`, F6: (w, o) => `O=${o('out').padStart(2)}`, F2: (w) => `S=${w.touch}` };
  for (const s of [2, 5]) {
    assert.match(line('MODE4', 'F1', String(s)), new RegExp(`SET SELECT {3}I=${s}`));
    for (const [f, re] of Object.entries(col)) [...S.LETTERS].forEach((c, j) => {
      const w = want(s, j), o = (k) => param(`s${s}.${c}.${k}`).options.find((y) => y[0] === w[k])[1];
      const t = line('MODE4', f, c).split(' | ')[0], [name, value = name] = re(w, o).split('|');
      assert.equal(t.slice(0, 2), `${c}=`, `I=${s} ${f} key ${c}: ${t}`); assert.equal(t.slice(11).trimEnd(), value, `I=${s} ${f} key ${c}: ${t}`);
      if (f === 'F7') assert.equal(t.slice(2, 11).trim(), name, `I=${s} key ${c}: ${t}`);
    });
  }
});

test('DDD-1 (emulated): the dynamics, SEQ TUNE and SEQ DECAY of a hit: the unit shows what the editor wrote, the editor reads what notes record', opt, async () => {
  const letters = [...S.LETTERS], key = (c) => T.T.notes[T.T.keys.indexOf(c)];
  {
    // 16 hits, one a step, through the editor; then the unit's own page for a hit (STEP RECORD, f6, the key held)
    const u = unit(), x = bench(u); await T.readMemory(x.api);
    const hits = Array.from({ length: 16 }, (_, k) => ({ step: k, c: letters[k % 14], dyn: 15 - k, tune: [-12, -7, -1, 0, 1, 5, 12, 0][k % 8], decay: (k * 5) % 16 }));
    groove.patterns.keep(x.api, 'P', 0, { name: 'Hits', timeSig: [4, 4], length: 96, events: hits.map((h) => ({ part: 'R', tick: 6 * h.step, note: key(h.c), vel: S.velOf(h.dyn), tune: h.tune, decay: h.decay })) });
    assert.deepEqual(await T.sendChanges(x.api), []);
    const sets = x.g.objectData.settings, name = (c) => S.instName(T.T, sets[L.entry * T.T.keys.indexOf(c)]);
    u.strength(200); u.key('MODE1', 'F1', '0', '0'); u.hold('REC'); u.key('STOP'); u.release('REC'); assert.match(u.text(), /^STEP RECORD.*S001\/016/);
    const held = (c) => { u.hold(c); u.run(200); const t = u.lcd()[0]; u.release(c); return [t.slice(0, 2), t.slice(2, 11).trim(), t.slice(11).trim()]; };
    for (const h of hits) {
      const pages = [['SEQ TUNE', `${h.tune < 0 ? '-' : '+'}${pp(Math.abs(h.tune))}`], ['SEQ DECAY', pp(h.decay)], ['SEQ DYNAMICS', pp(h.dyn)]];
      for (const [page, value] of pages) { u.key('F6'); assert.equal(u.lcd()[0].trim(), page); assert.deepEqual(held(h.c), [`${h.c}=`, name(h.c), value], `step ${h.step + 1}, ${page}`); }
      assert.equal(u.lcd()[1].slice(8), `S${pp(h.step + 1, 3)}/016`); u.key('YES');
    }
    // looking changed no hit (the unit may store the pattern's hits in another order)
    u.hold('REC'); u.key('STOP'); u.release('REC'); u.run(300); const sent = M.parseMemory(x.g.objectData.memory, L), now = memoryOf(u);
    assert.deepEqual(M.differences(sent, now).filter((w) => w !== 'PTN00'), []); assert.deepEqual(M.decodePattern(now.patterns[0]), M.decodePattern(sent.patterns[0]));
  }
  {
    // over MIDI: a note records a hit with its velocity; a held note 72-96 gives it a SEQ TUNE, a held note 9-24 a SEQ DECAY
    const u = new K.Unit('ddd1'); u.hold('REC'); u.key('STOP'); u.release('REC');
    const note = (n, v = 100) => { u.b.wire([0x90, n, v]); u.run(60); u.b.wire([0x80, n, 0]); u.run(60); }, with_ = (h, n) => { u.b.wire([0x90, h, 100]); u.run(60); note(n); u.b.wire([0x80, h, 0]); u.run(60); u.key('YES'); };
    const tunes = [72, 78, 84, 89, 96], decays = [9, 12, 16, 24], vels = [1, 64, 127];
    for (const h of tunes) with_(h, key('H')); for (const h of decays) with_(h, key('I')); for (const v of vels) { note(key('K'), v); u.key('YES'); }
    u.hold('REC'); u.key('STOP'); u.release('REC'); u.run(300); u.midiPage();
    const x = bench(u); await T.readMemory(x.api); const p = groove.patterns.open(x.api, 'P', 0), of = (c) => p.events.filter((e) => e.note === key(c));
    assert.deepEqual(of('H').map((e) => [e.tick, e.tune, e.decay]), tunes.map((h, k) => [6 * k, h - 84, 15]));
    assert.deepEqual(of('I').map((e) => [e.tick, e.tune, e.decay]), decays.map((h, k) => [6 * (5 + k), 0, h - 9]));
    assert.deepEqual(of('K').map((e) => S.dynOf(e.vel)), [1, 9, 15]); // (the unit's own scale of velocity)
  }
});

test('DDD-1 (emulated): every instrument of INST ASSIGN has the number the unit shows for it', opt, () => {
  // 53 values: the built-in instruments with their names, the sounds of the four ROM cards (no card here: NO INST), the two samples
  const list = S.instruments(T.T), base = M.emptyMemory(L, someMemory().sets), seen = [];
  assert.equal(list.length, 53); assert.deepEqual(list.map((o) => o[0]), list.map((_o, i) => i));
  for (let from = 0; from < list.length; from += 14) {
    const m = structuredClone(base); [...S.LETTERS].forEach((c, j) => { m.sets[0][L.entry * T.T.keys.indexOf(c)] = Math.min(from + j, list.length - 1); });
    const u = K.load(unit(), dumpOf(m)); u.strength(200);
    [...S.LETTERS].forEach((c, j) => { if (from + j < list.length) { u.key('MODE4', 'F7', c); seen.push(u.lcd()[0]); } });
  }
  list.forEach(([v, text], i) => {
    const t = seen[i], name = t.slice(2, 11).trim(), code = t.slice(11, 14);
    assert.equal(code, text.slice(0, 3), `value ${v}: ${t}`);
    assert.equal(name, v < T.T.internal.length ? T.T.internal[v] : text.startsWith('S-') ? text.slice(4) : 'NO INST', `value ${v}: ${t}`);
    assert.equal(S.instName(T.T, v), v < T.T.internal.length ? name : text.startsWith('S-') ? name : code);
  });
});

test('DDD-1 (emulated): the unit needs the pauses; without them it takes a damaged memory and says Finish.', opt, () => {
  const out = dumpOf(someMemory()), image = M.buildMemory(someMemory(), L);
  const run = (gaps) => { const u = K.load(unit(), out, gaps); return [u.lcd()[1].trim(), K.memoryDiff(u, image, L)]; };
  assert.deepEqual(run([def.gapAfter(out[0]), def.gapAfter(out[1])]), ['Finish.', 0]);
  assert.deepEqual(run([250, 5]), ['Finish.', 0]); assert.deepEqual(run([20, 40]), ['Finish.', 0]); // (the pauses have room)
  const [text, diff] = run([250, 0]); assert.equal(text, 'Finish.'); assert.ok(diff > 500, `${diff} bytes wrong, and the unit says Finish.`);
  assert.equal(run([0, 0])[0], 'Error End.');
  assert.equal(def.gapAfter(out[0]), 250); assert.equal(def.gapAfter(out[1]), 40);
});

test('DDD-1 (emulated): the bytes 80 and FF at the turn of the dump: the unit loads what the editor wrote, the editor reads what the unit sends', opt, () => {
  // The count of free bytes stands right before the turn (99E6). Make its low byte 80 or FF, and move the groups of seven
  // with FF bytes in a setting, so that the two halves of that byte fall on either side of the turn in some of the cases.
  let cases = 0;
  for (const low of [0x80, 0xff]) for (let shift = 0; shift < 7; shift++) {
    const m = M.emptyMemory(L, someMemory().sets); m.sets[3].fill(0xff, 6, 6 + shift);
    m.patterns[50] = M.encodePattern({ bars: 2, num: 4, den: 4, swing: 0, flam: 3, name: 'x', hits: [{ tick: 0, key: 15, dyn: 15, tune: -12, decay: 15 }, { tick: 0x80, key: 8, dyn: 0, decay: 0 }] });
    for (let n = 3; n < 297 && (M.freeBytes(m, L) & 255) !== low; n++) for (let k = 0; k < 3; k++) m.patterns[10 + k] = M.encodePattern({ bars: Math.floor((n + k) / 3), num: 1, den: 4, swing: 0, flam: 3, name: 'fill', hits: [] });
    assert.equal(M.freeBytes(m, L) & 255, low);
    const image = M.buildMemory(m, L), u = K.load(unit(), M.encodeDump(image, L));
    assert.match(u.text(), /MIDI LOAD\s+\|\s+Finish\./); assert.equal(K.memoryDiff(u, image, L), 0, `free ...${low.toString(16)}, ${shift} FF before`);
    const back = M.parseMemory(M.decodeDump(u.ask(M.dumpRequest(L)), L), L); assert.deepEqual(M.differences(M.asKept(m, L), back), [], `free ...${low.toString(16)}, ${shift} FF before: read back`);
    cases++;
  }
  assert.equal(cases, 14);
});

test('DDD-1 (emulated): PROTECT on: the unit takes nothing, and the editor says so', opt, async () => {
  const nv = K.load(unit(), dumpOf(someMemory())).nv(), u = unit({ nv, protect: true }), x = bench(u);
  await T.readMemory(x.api); const before = u8(x.g.objectData.memory);
  M.keep(x.st, 'patterns', 9, M.itemAt(x.st, 'patterns', 3, L));
  assert.match((await T.sendChanges(x.api))[0], /Read back different: PTN09\. If the DDD-1 shows PROTECT ON!, set PROTECT to OFF and send again/);
  assert.equal(K.memoryDiff(u, before, L), 0); assert.equal(T.pending(x.api).length, 1);
  const again = unit({ nv: u.nv(), protect: true }); K.load(again, dumpOf(M.emptyMemory(L))); assert.match(again.text(), /\|\s+PROTECT ON!/); assert.equal(K.memoryDiff(again, before, L), 0);
});

test('DDD-1 (emulated): a send that breaks off: the editor says so, and Put back brings the memory back', opt, async () => {
  const nv = K.load(unit(), dumpOf(someMemory())).nv(), putBack = (x) => T.memory.actions[1].run({ ...x.api, get data() { return x.g.objectData.memory; } });
  // a block lost on the way: the unit says Finish. with a memory that does not read; its own dump of it runs for a minute
  {
    let lose = 40; const u = unit({ nv }), x = bench(u, { cable: (b, n) => (n === lose ? null : b) });
    await T.readMemory(x.api); const before = u8(x.g.objectData.memory);
    M.keep(x.st, 'patterns', 9, M.itemAt(x.st, 'patterns', 3, L)); M.keep(x.st, 'songs', 5, M.itemAt(x.st, 'songs', 2, L));
    await assert.rejects(T.sendChanges(x.api), /Sent, but the DDD-1's memory read back damaged\. Wait until it shows Finish\. Then select Put back on the Memory page/);
    assert.equal(T.pending(x.api).length, 2); assert.match(u.text(), /MIDI SAVE\s+\|\s+Execute!/); // (it still sends)
    lose = -1; x.asked.length = 0; x.busy.length = 0; const t0 = x.client.ms;
    await putBack(x); assert.deepEqual(x.asked.map((a) => a[0]), ['Put back']); assert.match(x.said.at(-1), /^Put back\.$/); assert.ok(x.busy.includes('The DDD-1 still sends: wait'));
    assert.equal(K.memoryDiff(u, before, L), 0); assert.equal(T.pending(x.api).length, 2); assert.ok(x.client.ms - t0 < 120000, `Put back took ${Math.round((x.client.ms - t0) / 1000)} s`);
    assert.deepEqual(await T.sendChanges(x.api), []); assert.deepEqual(M.differences(M.parseMemory(before, L), memoryOf(u)), ['PTN09', 'SONG5']);
  }
  // everything after a block lost, the end block too: the unit waits (Execute!); the editor's next message ends that
  {
    let cut = 30; const u = unit({ nv }), x = bench(u, { cable: (b, n) => (n > cut ? null : b) });
    await T.readMemory(x.api); const before = u8(x.g.objectData.memory);
    x.g.setObjectData('memory', T.startImage());
    const r = await T.memory.actions[0].run({ ...x.api, get data() { return x.g.objectData.memory; } }).then(() => x.said.at(-1), (e) => e.message);
    assert.match(r, /Read back different: .*select Put back on the Memory page|read back damaged/); assert.doesNotMatch(u.text(), /Execute!/);
    cut = 1e9; await putBack(x); assert.match(x.said.at(-1), /^Put back\.$/); assert.equal(K.memoryDiff(u, before, L), 0);
  }
  // the unit's own way out of a wait, instrument key N (CANCEL), empties its memory: the editor never asks for it
  {
    const u = unit({ nv }); K.load(u, dumpOf(M.emptyMemory(L)).slice(0, 3)); assert.match(u.text(), /MIDI LOAD\s+\|\s+Execute!/);
    u.run(20000); assert.match(u.text(), /Execute!/); assert.deepEqual(u.ask(M.identityRequest(), { quiet: 300 }), []); // it waits, and the message that ends the wait is not answered
    const v = unit({ nv }); K.load(v, dumpOf(M.emptyMemory(L)).slice(0, 3)); v.key('N'); v.run(500); assert.match(v.text(), /MIDI LOAD\s+\|\s+Cancel End\./);
    const m = memoryOf(v); assert.equal(m.patterns.filter((r) => !M.isEmptyPattern(r)).length, 0); assert.equal(m.songs.filter((r) => !M.isEmptySong(r)).length, 0);
  }
});

test('DDD-1 (emulated): notes, OMNI, program change, song select, start and stop, the clock', opt, () => {
  const writes = (u, bytes) => { u.b.log = []; u.b.wire(bytes); u.run(100); const n = u.b.log.filter((x) => x[0] === 'w').length; u.b.log = null; return n; };
  {
    // a note plays a key when it is the key's note (the voice board is written to), on any channel while OMNI is ON
    const u = new K.Unit('ddd1'), plays = [];
    for (let n = 0; n < 128; n++) if (writes(u, [0x90, n, 100])) plays.push(n);
    assert.deepEqual(plays, T.T.notes.filter(Boolean).sort((a, b) => a - b));
    assert.ok(writes(u, [0x95, 36, 100]) > 0);
    u.key('MODE5', 'F4', 'F4', 'NO'); assert.match(u.text(), /MIDI RECEIVE\s+\| OMNI MODE; {2}OFF/);
    assert.equal(writes(u, [0x95, 36, 100]), 0); assert.ok(writes(u, [0x90, 36, 100]) > 0);
    // the keys send their notes with MIDI TRANSMIT, NOTE at AVAILABLE
    u.key('MODE5', 'F5', 'YES', 'MODE1'); u.b.sent(); u.strength(200);
    for (const c of S.LETTERS) { u.key(c); const n = T.T.notes[T.T.keys.indexOf(c)]; assert.equal(hex(u.b.sent()), hex([0x90, n, 0x7f, n, 0]), `key ${c}`); }
  }
  {
    // start, stop and continue are taken with CLOCK at INTERNAL too
    const u = new K.Unit('ddd1'); u.b.wire([0xfa]); u.run(300); assert.match(u.text(), /^PTN PLAY/); u.b.wire([0xfc]); u.run(300); assert.match(u.text(), /^PTN SELECT/);
  }
  {
    // CLOCK at MIDI: the unit follows the clock through a pattern of two bars
    const m = someMemory(), u = K.load(unit(), dumpOf(m)), clocks = (n) => { for (let i = 0; i < n; i++) { u.b.wire([0xf8]); u.run(8); } return u.lcd()[1].slice(0, 6); };
    u.key('MODE5', 'F3', 'YES', 'MODE1', 'F1', '0', '3'); assert.match(u.text(), /PTN SELECT.*\| P03-01 :P1/);
    u.b.wire([0xfa]); u.run(200); assert.match(u.text(), /^PTN PLAY/);
    assert.equal(clocks(48), 'P03-01'); assert.equal(clocks(60), 'P03-02'); assert.equal(clocks(96), 'P03-01'); assert.equal(clocks(96), 'P03-02');
    u.run(3000); assert.equal(u.lcd()[1].slice(0, 6), 'P03-02'); // no clock, no step
    u.b.wire([0xfc]); u.run(300); assert.match(u.text(), /^PTN SELECT/); u.b.wire([0xfb]); clocks(30); assert.match(u.text(), /^PTN PLAY/); u.b.wire([0xfc]); u.run(200);
    // song select in song mode; a program change is an instrument setting, taken in INST SETTING mode only
    u.key('MODE3'); u.b.wire([0xf3, 4]); u.run(300); assert.match(u.text(), /SONG SELECT.*\| S4-0001/);
    u.key('MODE4'); u.b.wire([0xc0, 3]); u.run(300); assert.match(u.text(), /SET SELECT {3}I=3/);
    u.key('MODE1'); u.b.wire([0xc0, 5]); u.run(300); u.key('MODE4'); assert.match(u.text(), /SET SELECT {3}I=3/);
  }
});

test('DDD-1 (emulated): a song plays its parts in the order and at the tempos the editor names', opt, () => {
  const m0 = M.emptyMemory(L, someMemory().sets);
  for (const [i, bars] of [[1, 1], [2, 2], [3, 3], [4, 1]]) m0.patterns[i] = M.encodePattern({ bars, num: 2, den: 4, swing: 0, flam: 3, name: `B${bars}`, hits: [{ tick: 0, key: 15, dyn: 15 }] });
  /** Play song 0 on the unit: the tempo of each bar it counts, from the time the bar took (the first and the last bar do not measure). */
  function played(parts, tempo = 240) {
    const m = structuredClone(m0); m.songs[0] = M.encodeSong({ name: 'T', tempo, set: 0, parts }, L);
    const u = K.load(unit(), dumpOf(m)); u.key('MODE3', 'F1', '0', 'START');
    const seen = []; let last = '';
    for (let t = 0, idle = 0; idle < 4000 && t < 90000; t += 10, idle += 10) { u.run(10); const x = u.lcd()[1].slice(0, 7); if (x !== last) { seen.push([t, x]); last = x; idle = 0; } }
    assert.equal(seen.at(-1)[1], 'S0-0001'); // back at the start when it has played
    const bars = seen.filter((x, i) => i + 1 < seen.length && seen[i + 1][0] - x[0] > 100);
    return bars.map((x) => { const next = seen[seen.indexOf(x) + 1]; return Math.round(120000 / (next[0] - x[0])); });
  }
  /** What the editor says: a bar for each bar of each part in play order, at the song's tempo with the tempo changes so far. */
  const said = (parts, tempo = 240) => { let now = tempo; const out = []; let by = 0; for (const { k, by: sum } of S.playOrder(parts)) { now = Math.max(40, Math.min(250, now + sum - by)); by = sum; for (let b = 0; b < M.decodePattern(m0.patterns[parts[k].pattern]).bars; b++) out.push(now); } return out; };
  const check = (name, parts) => {
    const got = played(parts), want = said(parts);
    assert.equal(got.length, want.length, `${name}: ${got.length} bars played, ${want.length} expected`);
    got.slice(1, -1).forEach((t, i) => assert.ok(Math.abs(t - want[i + 1]) <= 3, `${name}: bar ${i + 2} at ${t}, expected ${want[i + 1]} (${got.join(' ')})`));
  };
  check('three parts', [{ pattern: 1 }, { pattern: 2 }, { pattern: 3 }]);
  check('a repeat', [{ pattern: 1 }, { pattern: 2, repeat: { from: 1, times: 2 } }, { pattern: 4 }]);
  check('a repeat in a repeat', [{ pattern: 1 }, { pattern: 2, repeat: { from: 2, times: 1 } }, { pattern: 3, repeat: { from: 1, times: 1 } }, { pattern: 4 }]);
  check('tempo changes', [{ pattern: 1 }, { pattern: 1, tempoBy: -100 }, { pattern: 1 }, { pattern: 1, tempoBy: 50 }, { pattern: 1 }, { pattern: 1 }]);
  check('a repeat and a tempo change on one part', [{ pattern: 1 }, { pattern: 1, repeat: { from: 1, times: 1 }, tempoBy: -100 }, { pattern: 1 }, { pattern: 1 }]);
  check('a tempo change inside a repeat', [{ pattern: 1, tempoBy: -40 }, { pattern: 1, repeat: { from: 1, times: 2 } }, { pattern: 1 }, { pattern: 1 }]);
  check('the tempo stops at 40', [{ pattern: 1, tempoBy: -99 }, { pattern: 1, tempoBy: -99 }, { pattern: 1, tempoBy: -99 }, { pattern: 1, tempoBy: 30 }, { pattern: 1 }, { pattern: 1 }]);
});

test('DDD-1 (emulated): a dump from the Branch Library: the memory before it is kept, a broken send is told, Put back restores it', opt, async () => {
  const u = unit(), other = M.emptyMemory(L, M.parseMemory(M.decodeDump(unit().ask(M.dumpRequest(L), { quiet: 1500 }), L), L).sets), dump = (m) => M.encodeDump(M.buildMemory(m, L), L);
  const first = structuredClone(other), second = structuredClone(other);
  first.patterns[5] = M.encodePattern({ bars: 1, num: 4, den: 4, name: 'Kept', hits: [{ tick: 0, key: 0, dyn: 15 }] }); second.patterns[6] = M.encodePattern({ bars: 2, num: 4, den: 4, name: 'New', hits: [{ tick: 24, key: 1, dyn: 9 }] });
  const e = bench(u, { cable: (b) => { if (hit && M.kindOf(b, L) === 'data' && ++blocks === 20) { hit(); hit = null; } return b; } }); let hit = null, blocks = 0;
  assert.match(def.sendQuestion(dump(first)).text, /CANCEL\)? empties its memory/);
  assert.deepEqual(await K.fromLibrary(e, def, dump(first)), { refused: 0, unanswered: 0, back: {} }); assert.deepEqual(M.differences(memoryOf(u), M.asKept(first, L), L), []);
  assert.deepEqual(await K.fromLibrary(e, def, dump(second)), { refused: 0, unanswered: 0, back: {} }); assert.deepEqual(M.differences(e.st.before, M.asKept(first, L), L), []);
  // the CANCEL key in the middle of a send
  hit = () => u.key('N');
  const r = await K.fromLibrary(e, def, dump(first)); assert.ok(r.back.lost || r.back.unread, JSON.stringify(r)); assert.ok(M.differences(memoryOf(u), M.asKept(second, L), L).length, 'the unit lost it');
  assert.deepEqual(M.differences(e.st.before, M.asKept(second, L), L), []);
  await def.objects.find((o) => o.key === 'memory').actions.find((a) => a.label === 'Put back').run(e.api);
  assert.deepEqual(M.differences(memoryOf(u), M.asKept(second, L), L), []);
});

test('DDD-1 (emulated): another model in the header is ignored; the unit does not look at the maker and the channel', opt, async () => {
  const u = unit(), request = M.dumpRequest(L);
  await ignoresOthers({ only: 'model', write: M.encodeDump(M.buildMemory(someMemory(), L), L), request, send: (m) => { if (m.length === request.length) return u.ask(m, {}); u.b.sent(); u.b.wire([...m]); u.run(m.length < 20 ? 250 : 40); return u.b.sent(); } });
});
