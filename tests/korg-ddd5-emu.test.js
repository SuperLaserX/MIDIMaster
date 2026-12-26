// Korg DDD-5: the editor against the unit's own program (Korg_DDD-5_OS-27C512 on the emulated board, tools/korg/ddd).
// What the unit sends is read, what the editor sends is loaded by the unit's own code, and the unit's own pages show it.
// Skips without the program (re/ is not in the repository). Against the simulated unit: korg-ddd5.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const TOOL = '../tools/korg/ddd/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have('ddd5') };
const { default: def } = await import('../js/devices/defs/korg-ddd5.js');
const M = await import('../js/devices/defs/korg-ddd-memory.js');
const S = await import('../js/devices/defs/korg-ddd-model.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const T = def._test, { groove, L } = T, u8 = (x) => Uint8Array.from(x), hex = (b) => Buffer.from(b).toString('hex'), pp = (n, w = 2) => String(n).padStart(w, '0');
const BOOT = { boot: 9000 };

/** The editor with the emulated unit `u` on its port. */
function bench(u, { cable = null, ask = () => true } = {}) {
  const asked = [], said = [], busy = [], events = {};
  const g = {
    def, connected: true, entry: { model: 'DDD-5' }, objectData: {}, loadedKeys: new Set(), client: K.clientOf(u, def, { cable, name: 'DDD-5' }),
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy(_n, t) { if (t && t !== busy.at(-1)) busy.push(t); }, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, get data() { return g.objectData.memory; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push([title, text]); return ask(title, text); }, refresh() {} };
  return { g, api, u, asked, said, busy, st: M.stateOf(g), client: g.client };
}
const unit = (o) => new K.Unit('ddd5', { ...BOOT, ...o }).midiPage();
const memoryOf = (u) => M.parseMemory(M.decodeDump(unit({ nv: u.nv() }).ask(M.dumpRequest(L), { quiet: 1500 }), L), L);
const key = (c) => T.T.notes[T.T.keys.indexOf(c)];

test('DDD-5 (emulated): system exclusive only on DATA TRANSFER, MIDI; the dump is its memory, byte for byte', opt, () => {
  const u = new K.Unit('ddd5', BOOT);
  assert.deepEqual(u.ask(M.identityRequest()), []); assert.deepEqual(u.ask(M.dumpRequest(L)), []); // PTN SELECT shows
  u.midiPage(); assert.match(u.text(), /DATA TRANSFER\s+\|\s+\*MIDI\*/);
  assert.equal(hex(u.ask(M.identityRequest())[0]), 'f0423016f7');
  // the dump, with the times: the pauses the unit leaves are the pauses the editor leaves when it sends (def.gapAfter)
  const b = u.b, t = []; b.sent(); b.wire(M.dumpRequest(L));
  for (let ms = 0, n = b.tx.length, idle = 0; idle < 2000; ms += 0.25) { b.run(0.25); if (b.tx.length !== n) { for (let i = n; i < b.tx.length; i++) t.push([ms, b.tx[i]]); n = b.tx.length; idle = 0; } else idle += 0.25; }
  const starts = t.filter((x) => x[1] === 0xf0), ends = t.filter((x) => x[1] === 0xf7), gaps = starts.slice(1).map((s, i) => s[0] - ends[i][0]);
  const msgs = K.split(u8(t.map((x) => x[1]).filter((x) => x < 0xf8)));
  assert.equal(msgs.length, 107); assert.deepEqual(msgs.map((x) => M.kindOf(x, L)), ['start', ...Array(105).fill('data'), 'end']); assert.match(u.text(), /MIDI SAVE\s+\|\s+Finish\./);
  assert.ok(gaps[0] > 150 && gaps[0] <= 250, `after the start block ${gaps[0]} ms`); assert.ok(gaps.slice(1).every((x) => x > 20 && x <= 40), `between blocks ${Math.min(...gaps.slice(1))}-${Math.max(...gaps.slice(1))} ms`);
  assert.ok(t.at(-1)[0] - t[0][0] < 6500); assert.ok(def.fullDump[0].expect(msgs)); assert.equal(hex(def.fullDump[0].bytes()), hex(M.dumpRequest(L)));
  const image = M.decodeDump(msgs, L), m = M.parseMemory(image, L);
  assert.equal(K.memoryDiff(u, image, L), 0); assert.equal(K.memoryDiff(u, M.buildMemory(m, L), L), 0);
  assert.deepEqual(M.encodeDump(image, L).map(hex), msgs.map(hex));
  assert.equal(u.word(L.freeAt), M.freeBytes(m, L)); assert.equal(m.patterns.filter((r) => !M.isEmptyPattern(r)).length, 0); assert.equal(m.songs.filter((r) => !M.isEmptySong(r)).length, 0);
  // the names the unit gives its empty patterns and songs are the ones the editor gives; its combinations are empty as the editor's
  m.patterns.forEach((r, i) => assert.equal(hex(r), hex(M.emptyPattern(i)), `pattern ${i}`)); m.songs.forEach((r, i) => assert.equal(hex(r), hex(M.emptySong(i, L)), `song ${i}`));
  m.combis.forEach((c, i) => assert.equal(hex(c), hex(M.emptyCombi()), `combination ${i + 1}`)); assert.equal(m.combis.length, 8);
  assert.deepEqual(def.libraryItems(msgs).map((x) => [x.label, x.name]), [['Whole memory', '0 patterns, 0 songs'], ['Instrument settings', '']]);
  assert.deepEqual([...new Set(msgs.map(def.describe))], ['DDD-5 dump, start block', 'DDD-5 dump, data block', 'DDD-5 dump, end block']);
  // a SAVE from its panel (START, then +1 / YES) says 07h and holds the same
  const v = unit(); v.b.sent(); v.key('START'); assert.match(v.text(), /MIDI SAVE\s+\|\s+Ready\?/); v.key('YES'); v.run(9000);
  const panel = K.split(v.b.sent()); assert.equal(panel.length, 107); assert.equal(hex(panel[0].slice(0, 8)), 'f0423007487f1616'); assert.equal(hex(panel.at(-1)), 'f04230074ff7');
  assert.deepEqual(M.differences(m, M.parseMemory(M.decodeDump(panel, L), L), L), []); assert.equal(def.libraryItems(panel).length, 2);
  // the notes of the keys after a reset, in the unit's own table, are the ones the editor plays
  assert.deepEqual([...u.ram(0xc631, 16)].map((n, i) => (T.T.keys[i] === ' ' ? 0 : n)), T.T.notes);
});

test('DDD-5 (emulated): what is recorded on the panel is what the editor reads', opt, async () => {
  const u = new K.Unit('ddd5', BOOT); u.strength(255);
  const rec = () => { u.hold('REC'); u.key('STOP'); u.release('REC'); };
  // P00: 2 bars by step recording (a key puts its hit on the step and goes one on; +1 and -1 go a step on and back)
  u.key('F3', '0', '2'); rec(); u.key('A', 'YES', 'H'); for (let i = 0; i < 15; i++) u.key('YES'); u.key('B', 'YES', 'N', 'NO', 'NO', 'NO', 'D'); u.hold('FLAM'); u.key('G'); u.release('FLAM'); rec(); u.run(300);
  // P03 in 3/8
  u.key('F1', '0', '3', 'F2', '0', '3', 'CURSOR', '3'); rec(); u.key('I', 'J'); rec(); u.run(300);
  // song 00: P05, P07, back to part 1 two more times, P08, tempo up by 10, song 23
  u.key('MODE3', 'F2', '0', '5', 'YES', '0', '7', 'F3', '0', '1', '0', '2', 'YES', '0', '8', 'F4', '1', '0', 'YES', 'LEFT', '2', '3', 'YES', 'F1');
  // instrument setting I=0, key A: the next instrument, its pan one step to the right
  u.key('MODE4', 'F6', 'A', 'YES', 'F3', 'A', 'YES'); const shown = u.lcd()[0];
  u.midiPage();
  const x = bench(u); await T.readMemory(x.api);
  assert.equal(K.memoryDiff(u, x.g.objectData.memory, L), 0);
  const at = (p, c) => p.events.filter((e) => e.note === key(c)).map((e) => e.tick);
  const p0 = groove.patterns.open(x.api, 'P', 0);
  assert.deepEqual([p0.length, p0.timeSig, p0.events.length], [192, [4, 4], 6]);
  assert.deepEqual([at(p0, 'A'), at(p0, 'H'), at(p0, 'B'), at(p0, 'D'), at(p0, 'G'), at(p0, 'N')], [[0], [12], [108], [108], [114], [120]]);
  assert.deepEqual(p0.events.map((e) => [e.vel, e.tune, e.decay, e.flam]).filter((e, i, l) => l.findIndex((o) => String(o) === String(e)) === i), [[127, 0, 15, 0], [127, 0, 15, 1]]); assert.equal(p0.events.find((e) => e.flam).note, key('G'));
  const p3 = groove.patterns.open(x.api, 'P', 3); assert.deepEqual([p3.length, p3.timeSig, at(p3, 'I'), at(p3, 'J')], [36, [3, 8], [0], [6]]);
  const song = groove.songs.open(x.api, 0);
  assert.deepEqual(song.steps, [{ pattern: 5, repFrom: 0, times: 1, tempoBy: 0 }, { pattern: 7, repFrom: 1, times: 2, tempoBy: 0 }, { pattern: 8, repFrom: 0, times: 1, tempoBy: 10 }, { pattern: S.SONG_PART + 23, repFrom: 0, times: 1, tempoBy: 0 }]);
  // the key's setting as the unit's page shows it
  const sets = x.g.objectData.settings, param = (k) => T.settings.params.find((p) => p.key === k), text = (k) => { const p = param(k), v = readParam(sets, p); return p.options ? p.options.find((o) => o[0] === v)[1] : v; };
  assert.match(shown, new RegExp(`^A=\\s*${text('s0.A.inst').slice(4)}\\s+P=\\s*${text('s0.A.out')}\\s*$`)); assert.equal(text('s0.A.inst'), 'I02 BASS 2'); assert.equal(text('s0.A.out'), 'R1');
  // every pattern and song of the unit comes out of the editor's own writer the same
  const m = M.parseMemory(x.g.objectData.memory, L);
  m.patterns.forEach((r, i) => { assert.equal(hex(M.encodePattern(M.decodePattern(r))), hex(r), `pattern ${i}`); assert.equal(hex(S.patternBytes(T.T, S.patternModel(T.T, r), i).data), hex(r), `pattern ${i} by its model`); });
  m.songs.forEach((r, i) => { assert.equal(hex(M.encodeSong(M.decodeSong(r, L), L)), hex(r), `song ${i}`); assert.equal(hex(S.songBytes(T.T, S.songModel(r, L), r)), hex(r), `song ${i} by its model`); });
});

test('DDD-5 (emulated): the editor sends its changes; the unit loads them and shows every value on its own pages', opt, async () => {
  const u = unit(), x = bench(u); await T.readMemory(x.api);
  const ev = (tick, c, vel, more = {}) => ({ part: 'R', tick, note: key(c), vel, ...more });
  // patterns of every kind of time signature, with a name, bars, swing and flam
  const pats = [[0, 'Four', [4, 4], 1, 0, 3], [7, 'Seven8', [7, 8], 2, 4, 6], [42, 'Nine16', [9, 16], 3, 9, 9], [63, '5 over32', [5, 32], 1, 1, 0], [99, 'Last one', [8, 4], 4, 2, 1]];
  for (const [i, name, sig, bars, swing, flam] of pats) {
    const bar = M.sigOf(M.sigByte(...sig)).bar;
    groove.patterns.keep(x.api, 'P', i, { name, timeSig: sig, length: bars * bar, swingValue: swing, flamValue: flam, events: [ev(0, 'A', 127), ev(12, 'G', 60, { tune: 5, decay: 9 }), ev(bar - 1, 'N', 60, { tune: -7, decay: 3 }), ev(bars * bar - 1, 'H', 20, { flam: 1 })] });
  }
  // a song with every kind of part
  groove.songs.keep(x.api, 12, { name: 'My song', tempo: 97, set: 3, steps: [{ pattern: 7 }, { pattern: 42, repFrom: 1, times: 3 }, { pattern: 99, tempoBy: -12 }, { pattern: S.SONG_PART + 23, tempoBy: 99 }, { pattern: 0, repFrom: 3, times: 99 }] });
  // instrument settings: two of them, every key, every column
  const sets = u8(x.g.objectData.settings), P = (k) => T.settings.params.find((p) => p.key === k), want = {};
  for (const s of [1, 5]) [...S.LETTERS].forEach((c, j) => {
    const v = { inst: (s * 7 + j * 3) % 45, mode: j % 3, tune: (j * 9 + s) % 128, decay: (j + s) % 16, level: 15 - j, out: (j + s) % 7, touch: (j + s) % 10 };
    for (const [col, val] of Object.entries(v)) writeParam(sets, P(`s${s}.${c}.${col}`), val);
    want[`${s}${c}`] = v;
  });
  x.g.setObjectData('settings', sets);
  assert.deepEqual(await T.sendChanges(x.api), []); assert.equal(T.pending(x.api).length, 0);
  assert.match(x.asked[0][1], /7 changes: PTN00, PTN07, PTN42, PTN63, PTN99, SNG12 and 1 more\. Everything else on it stays\. The DDD-5 must show DATA TRANSFER, MIDI/);
  assert.equal(K.memoryDiff(u, x.g.objectData.memory, L), 0); assert.match(u.text(), /MIDI SAVE\s+\|\s+Finish\./);
  assert.ok(x.client.ms < 30000, `${x.client.ms} ms`); // two reads, the send, the read after it
  // the unit's own pages
  const line = (...keys) => u.key(...keys).text();
  for (const [i, name, sig, bars, swing, flam] of pats) {
    const n = pp(i);
    assert.match(line('MODE1', 'F1', ...n), new RegExp(`PTN SELECT.*\\| P${n}-01 :${name.padEnd(8)}`), `PTN${n}`);
    assert.match(line('F2'), new RegExp(`TIME SIGNATURE\\s+\\| PTN${n};\\s+${pp(sig[0])}/${sig[1]}\\s`), `PTN${n} time signature`);
    assert.match(line('F3'), new RegExp(`NUMBER OF BARS\\s+\\| PTN${n};\\s+BAR${pp(bars)}\\s`), `PTN${n} bars`);
    assert.match(line('F5'), new RegExp(`\\| FLAM ;PTN${n} = ${flam}\\s`), `PTN${n} flam`);
    assert.match(line('MODE2', 'F2'), new RegExp(`SWING VALUE\\s+\\| PTN${n} = ${swing}\\s`), `PTN${n} swing`);
  }
  assert.match(line('MODE3', 'F1', '1', '2'), /SONG SELECT {2}I=3 \| S12-001:My song /);
  assert.match(line('F7'), /TEMPO.*= 097/);
  // SONG CREATE steps through every part, its repeat and its tempo change
  const pages = ['PART01 = PTN07', 'PART02 = PTN42', 'PART02a<TO 01x03', 'PART03 = PTN99', 'PART03a<DOWN 12', 'PART04 = SNG23', 'PART04a< UP  99', 'PART05 = PTN00', 'PART05a<TO 03x99'];
  pages.forEach((want1, k) => { const t = line(k ? 'YES' : 'F2'); assert.equal(t.split(' | ')[1].trimEnd(), want1, `song page ${k + 1}`); assert.match(t, /^CREATE12My song /); });
  u.key('F1'); u.strength(200);
  const now = x.g.objectData.settings, shownName = (v) => (v < 29 ? T.T.internal[v] : 'NO INST'), number = (v) => (v < 29 ? `I${pp(v + 1)}` : `C${1 + ((v - 29) >> 3)}${1 + ((v - 29) & 7)}`);
  for (const s of [1, 5]) {
    assert.match(line('MODE4', 'F1', String(s)), new RegExp(`SET SELECT {3}I=${s}`));
    for (const c of S.LETTERS) {
      const w = want[`${s}${c}`], got = (f) => { u.key('MODE4', f, c); return u.lcd()[0]; };
      const a = got('F6'); assert.equal(a.slice(0, 2), `${c}=`); assert.equal(a.slice(2, 10).trim(), shownName(w.inst), `I=${s} key ${c}: ${a}`); assert.equal(a.slice(11, 14), number(w.inst)); assert.equal(a.slice(15, 16), 'EMP'[w.mode], `I=${s} key ${c} mode: ${a}`);
      assert.equal(got('F2').slice(11).trim(), `L=${pp(w.level)}`, `I=${s} key ${c} level`);
      assert.equal(got('F3').slice(11).replace(/ /g, ''), `P=${T.T.outputs.find((o) => o[0] === w.out)[1]}`, `I=${s} key ${c} pan`);
      assert.equal(got('F4').slice(11).trim(), `T=${pp(w.tune, 3)}`, `I=${s} key ${c} tune`);
      assert.equal(got('F5').slice(11).trim(), `D=${pp(w.decay)}`, `I=${s} key ${c} decay`);
      assert.equal(got('F7').slice(11).trim(), `S=${w.touch}`, `I=${s} key ${c} touch`);
      assert.equal(S.keyLabel(T.T, now, s, S.keysOf(T.T).find((k) => k.letter === c)), `${c} ${w.inst < 29 ? T.T.internal[w.inst] : `C${1 + ((w.inst - 29) >> 3)}${1 + ((w.inst - 29) & 7)}`}`);
    }
  }
  // a hit's own values on the unit's pages: STEP RECORD, f6 (SEQ TUNE, SEQ DECAY, SEQ DYNAMICS), the key held
  u.key('MODE4', 'F1', '0', 'MODE1', 'F1', '0', '0'); u.hold('REC'); u.key('STOP'); u.release('REC'); assert.match(u.text(), /^STEP RECORD.*S001\/016/);
  u.key('YES', 'YES'); assert.match(u.text(), /S003\/016/);
  const held = (c) => { u.hold(c); u.run(200); const t = u.lcd()[0]; u.release(c); u.run(100); return t.slice(11).trim(); };
  u.key('F6'); assert.equal(u.lcd()[0].trim(), 'SEQ TUNE'); assert.equal(held('G'), '+05');
  u.key('F6'); assert.equal(u.lcd()[0].trim(), 'SEQ DECAY'); assert.equal(held('G'), '09');
  u.key('F6'); assert.equal(u.lcd()[0].trim(), 'SEQ DYNAMICS'); assert.equal(held('G'), pp(S.dynOf(60)));
});

test('DDD-5 (emulated): the pauses the unit needs; a send that loses a block is told, and Put back repairs it', opt, async () => {
  const some = () => { const m = M.emptyMemory(L); for (let s = 0; s < L.sets; s++) m.sets[s] = T.T.initSet(); for (let i = 0; i < 30; i++) m.patterns[i * 3] = M.encodePattern({ bars: 2, num: 4, den: 4, swing: 4, flam: 6, name: `P${i}`, hits: Array.from({ length: 40 + i }, (_, k) => ({ tick: k * 4, key: [15, 6, 0, 9][k % 4], dyn: 15, tune: k % 3 ? 0 : -5, decay: 15 })) }); m.songs[2] = M.encodeSong({ name: 'A song', tempo: 97, set: 3, parts: [{ pattern: 3 }, { pattern: 6, repeat: { from: 1, times: 2 } }] }, L); return m; };
  const m = some(), image = M.buildMemory(m, L), msgs = M.encodeDump(image, L);
  // with the unit's own pauses every byte arrives, and nothing is changed by the unit; without the pause after a block not
  for (const [gaps, ok] of [[[250, 40], true], [[250, 0], false], [[0, 0], false]]) {
    const u = K.load(unit(), msgs, gaps), d = K.memoryDiff(u, image, L);
    assert.equal(d === 0, ok, `pauses ${gaps}: ${d} bytes differ (${u.text()})`);
    if (ok) { assert.match(u.text(), /MIDI LOAD\s+\|\s+Finish\./); assert.deepEqual(M.differences(m, memoryOf(u), L), []); assert.equal(hex(u.ask(M.identityRequest())[0]), 'f0423016f7'); }
  }
  // a dump that stops: the unit waits; the next message ends the wait and is not answered; a whole dump repairs
  {
    const u = K.load(unit(), msgs.slice(0, 51), [250, 40], 3000); assert.match(u.text(), /MIDI LOAD\s+\|\s+Execute!/);
    assert.deepEqual(u.ask(M.identityRequest()), []); assert.equal(hex(u.ask(M.identityRequest())[0]), 'f0423016f7');
    K.load(u, msgs); assert.equal(K.memoryDiff(u, image, L), 0);
  }
  // the editor: a cable that loses a block of the send
  const u = K.load(unit(), msgs), lose = { at: 0 }, x = bench(u, { cable: (b, n) => (n === lose.at ? null : b) });
  await T.readMemory(x.api); const before = u8(x.g.objectData.memory);
  groove.patterns.keep(x.api, 'P', 9, { name: 'New', timeSig: [4, 4], length: 96, events: [{ part: 'R', tick: 0, note: key('A'), vel: 100 }] });
  lose.at = x.client.sent.length + 30;
  await assert.rejects(T.sendChanges(x.api), /read back damaged|Read back different/); assert.equal(x.st.broken, true); assert.equal(T.pending(x.api).length, 1);
  lose.at = 0; await T.memory.actions[1].run(x.api); assert.match(x.said.at(-1), /Put back/); assert.equal(x.st.broken, false);
  assert.deepEqual(M.differences(M.parseMemory(before, L), memoryOf(u), L), []);
  assert.deepEqual(await T.sendChanges(x.api), []); assert.deepEqual(M.differences(M.parseMemory(before, L), memoryOf(u), L), ['PTN09']);
});

// CHANGE OPERATION: the unit's own program with songs that have sections and combinations sent by the editor. Pattern n of the
// checks has swing n % 10, which its displays show as S=n.
const SONGS = { 0: { marks: [1, 2, 3, 4], tempo: 240, set: 0 }, 1: { marks: [5, 6, 7, 8], tempo: 200, set: 2 }, 2: { marks: [9, 0x7f, 0x7f, 0x84], tempo: 180, set: 0 }, 23: { marks: [99, 98, 0x7f, 97], tempo: 90, set: 5 } };
const COMBIS = { 0: [[0, 0], [0, 2], [1, 0], [1, 2], [0, 1], [1, 3], 240], 1: [[2, 0], [2, 2], [1, 3], [1, 1], [null, 0], [null, 0], 41], 7: [[23, 3], [22, 2], [21, 1], [20, 0], [19, 3], [18, 2], 250] };
async function operated(more = {}) {
  const u = unit(), x = bench(u); await T.readMemory(x.api);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 97, 98, 99]) M.keep(x.st, 'patterns', n, M.encodePattern({ bars: n === 1 || n === 5 ? 2 : 1, num: 4, den: 4, swing: n % 10, flam: 3, name: `Pat ${n}`, hits: [0, 24, 48, 72].map((tick) => ({ tick, key: 0, dyn: 10 })) }), L);
  for (const [i, s] of Object.entries(SONGS)) M.keep(x.st, 'songs', +i, M.encodeSong({ name: `Song ${i}`, parts: [], ...s }, L), L);
  for (const [i, c] of Object.entries({ ...COMBIS, ...more })) M.keep(x.st, 'combis', +i, M.encodeCombi({ steps: c.slice(0, 6).map(([song, section]) => ({ song, section })), tempo: c[6] }, L), L);
  assert.deepEqual(await T.sendChanges(x.api), []);
  return { u, x };
}
/** What the display shows while `ms` pass, each state once: "S00R 1" (song, section, pattern's swing); combinations "Fa=S00F 3". */
const course = (u, ms) => { const out = []; let last = ''; for (let t = 0; t < ms; t += 40) { u.run(40); const m = u.text().match(/S[=:](.).*\| (?:C\d\d(.. ?=S\d\d[RIFE])|(S\d\d[RIFE])-)/); const s = m ? `${(m[2] ?? m[3]).replace(' ', '')} ${m[1]}` : u.text(); if (s === last && s !== out.at(-1)) out.push(s); last = s; } return out; }; // (seen twice: not a display half written)

test('DDD-5 (emulated): the sections of a song and the combinations on the unit\'s own pages; its panel\'s changes are read', opt, async () => {
  const { u, x } = await operated();
  for (const [i, s] of Object.entries(SONGS)) {
    u.key('MODE3', 'F1', ...pp(i), 'F2');
    for (const [k, want] of ['RHYTHM =', 'INTRO  =', 'FILL-IN=', 'ENDING ='].entries()) { const v = s.marks[k] & 0x7f; assert.equal(u.key('NO').lcd()[1].replace(/\{0\}/g, '-').trimEnd(), `${want} PTN${v === 0x7f ? '--' : pp(v)}`, `song ${i} ${want}`); }
  }
  u.key('MODE5', 'F7', 'YES');
  for (const [i, c] of Object.entries(COMBIS)) {
    u.key('MODE4', '4', String(+i + 1));
    for (const [k, [letters]] of M.STEPS.entries()) {
      if (k) u.key('NO'); // (its -1 goes on to the next step here, +1 back)
      const [song, section] = c[k], t = [u.lcd()[0].replace('{1}', '♩'), u.lcd()[1]];
      assert.equal(t[1].replace(/\{0\}/g, '-'), `C4${+i + 1}${letters.padEnd(2)}=S${song === null ? '--' : pp(song)}${song === null ? 'R' : 'RIFE'[section]}:CMBN${+i + 1}`, `combination ${+i + 1} step ${letters}`);
      assert.equal(t[0].slice(1, 5), `=${pp(c[6], 3)}`); assert.equal(t[0].slice(8, 10), 'S:');
    }
  }
  // changed on the panel: a section's pattern (SONG CREATE), a step's song and section
  u.key('MODE4', '4', '2', 'YES', 'YES', 'CURSOR', '1', '7', 'NO'); assert.match(u.text(), /\| C42I =S17I:CMBN2/);
  // CHANGE OPERATION again: back to PROGRAMMABLE, and kept over power off, as PRESET is
  assert.match(new K.Unit('ddd5', { nv: u.nv(), boot: 3000 }).text(), /KORG DDD-5\s+\|\s+PRESET/); u.key('MODE5', 'F7', 'YES');
  assert.match(new K.Unit('ddd5', { nv: u.nv(), boot: 3000 }).text(), /KORG DDD-5\s+\|\s+PROGRAMMABLE/);
  const v = new K.Unit('ddd5', { ...BOOT, nv: u.nv() }); v.key('MODE3', 'F1', '0', '5', 'F2', 'NO', 'NO', 'NO', '4', '2'); assert.match(v.text(), /CREATE05.*\| FILL-IN= PTN42/);
  v.midiPage(); const y = bench(v); await T.readMemory(y.api); assert.equal(K.memoryDiff(v, y.g.objectData.memory, L), 0);
  assert.deepEqual(M.decodeCombi(M.itemAt(y.st, 'combis', 1, L)).steps[4], { song: 17, section: 1, flag: 0 }); assert.deepEqual(M.decodeSong(M.itemAt(y.st, 'songs', 5, L), L).marks, [0x7f, 0x7f, 42, 0x7f]);
});

test('DDD-5 (emulated): TAP TEMPO/CANCEL ends a waiting load and empties the memory', opt, async () => {
  const { u } = await operated(), nv = u.nv(), dump = u.ask([0xf0, 0x42, 0x30, 0x16, 0x10, 0xf7]);
  for (const n of [0, 3]) { // before the first message (REC/LOAD, YES), and in the middle of a dump
    const v = new K.Unit('ddd5', { ...BOOT, nv }); v.midiPage(); if (n) K.load(v, dump.slice(0, n)); else v.key('REC', 'YES');
    assert.match(v.text(), /MIDI LOAD\s+\|\s+Execute!/); assert.match(v.cancel().text(), /MIDI LOAD\s+\|\s+Cancel End\./);
    assert.ok(M.parseMemory(v.nv().slice(L.from - v.base, L.top + 1 - v.base), L).patterns.every(M.isEmptyPattern));
  }
});

test('DDD-5 (emulated): what each section and step does when the unit plays; a rhythm without a fill-in clears its memory', opt, async () => {
  const { u } = await operated({ 2: [[0, 0], [null, 0], [null, 0], [null, 0], [null, 0], [null, 0], 240] });
  const nv = u.nv(), FILL = 'FLAM', END = 'ROLL', on = (...keys) => { const v = new K.Unit('ddd5', { ...BOOT, nv }); v.key('MODE5', 'F7', 'YES', ...keys); return v; }, tap = (v, k) => v.b.press(...v.keys[k], 80);
  // a song: with the fill-in key INTRO first, with START not; RHYTHM repeats; a fill-in for the rest of the bar; ENDING, then it stops
  let v = on(); tap(v, FILL); assert.deepEqual(course(v, 5000), ['S00I 2', 'S00R 1']);
  v = on(); tap(v, 'START'); assert.deepEqual(course(v, 1300), ['S00R 1']); tap(v, FILL); assert.deepEqual(course(v, 3000), ['S00F 3', 'S00R 1']); tap(v, END); assert.deepEqual(course(v, 4500).slice(0, 2), ['S00R 1', 'S00E 4']); assert.equal(v.ram(0xc054)[0] & 0x80, 0);
  // ENDING with bit 7: not played. No FILL-IN: nothing happens
  v = on('MODE3'); tap(v, 'START'); v.run(1300); tap(v, FILL); assert.deepEqual(course(v, 2000), ['S02R 9']); tap(v, END); assert.deepEqual(course(v, 3000), ['S02R 9']); assert.equal(v.ram(0xc054)[0] & 0x80, 0);
  // a combination: Fa during Ra; pressed again while Fa plays, on with Rb, whose fill-in is Fb; I first and E last
  v = on('MODE4'); tap(v, FILL); assert.deepEqual(course(v, 2500), ['I=S00I 2', 'Ra=S00R 1']); tap(v, FILL); assert.deepEqual(course(v, 2500), ['Fa=S00F 3', 'Ra=S00R 1']);
  v = on('MODE4'); tap(v, 'START'); v.run(900); tap(v, FILL); tap(v, FILL); assert.deepEqual(course(v, 1500), ['Fa=S00F 3', 'Rb=S01R 5']); tap(v, FILL); assert.deepEqual(course(v, 2500), ['Fb=S01F 7', 'Rb=S01R 5']); tap(v, END); assert.ok(course(v, 4500).includes('E=S01E 8')); assert.equal(v.ram(0xc054)[0] & 0x80, 0);
  // PTN31 as a fill-in: plays in a song, not in a combination (the unit takes 1Fh for "no song" at the wrong place)
  for (const [n, combi, plays] of [[30, true, true], [31, true, false], [31, false, true]]) {
    v = on(...(combi ? ['MODE4'] : [])); v.b.mem[L.songAt + 13 - v.base] = n; tap(v, 'START'); v.run(900); tap(v, FILL); assert.equal(course(v, 400).some((s) => /S00F/.test(s)), plays, `PTN${n} ${combi}`);
    assert.deepEqual(M.muteFills(u8([...v.ram(L.combiAt, 7)]), (k) => u8([...v.ram(L.songAt + L.songSize * k, 20)])), n === 31 ? ['Fa'] : []);
  }
  // song select selects a song here too, no message a combination
  v = on(); v.b.wire([0xf3, 1]); v.run(300); assert.match(v.text(), /\| S01R-/); v = on('MODE4'); v.b.wire([0xf3, 1]); v.run(300); assert.match(v.text(), /\| C41Ra=S00R/);
  // CMBN3 has a rhythm and no fill-in: the fill-in key makes the unit's program run wild; it resets and its memory is empty
  v = on('MODE4', '4', '3'); assert.deepEqual(M.riskOf(u8([...v.ram(L.combiAt + 14, 7)])), ['Fa']); tap(v, 'START'); v.run(1300); tap(v, FILL); v.run(9000);
  assert.match(v.text(), /PTN SELECT.*P00-01 :\*PTN-00\*/); const left = M.parseMemory(v.nv().slice(L.from - v.base, L.top + 1 - v.base), L); assert.equal(left.patterns.filter((r) => !M.isEmptyPattern(r)).length, 0); assert.ok(left.combis.every(M.isEmptyCombi));
});

test('DDD-5 (emulated): a song plays its repeats and tempo changes in the order the editor says', opt, () => {
  const parts = [{ pattern: 1 }, { pattern: 2, repeat: { from: 1, times: 2 } }, { pattern: 3, repeat: { from: 3, times: 1 }, tempoBy: 40 }, { pattern: 4, repeat: { from: 2, times: 1 }, tempoBy: -20 }, { pattern: 5 }];
  const u = new K.Unit('ddd5', BOOT), m = M.parseMemory(u.nv().slice(L.from - u.base, L.top + 1 - u.base), L);
  for (let n = 1; n < 6; n++) m.patterns[n] = M.encodePattern({ bars: 1, num: 4, den: 4, name: `P${n}`, hits: [{ tick: 0, key: 0, dyn: 10 }] });
  m.songs[0] = M.encodeSong({ name: 'Order', tempo: 200, set: 0, parts }, L); u.b.mem.set(M.buildMemory(m, L), L.from - u.base);
  u.key('MODE3', 'START'); const got = []; let bar = '';
  for (let t = 0; t < 40000 && /PLAY/.test(u.text()); t += 20) { const s = u.lcd()[1].slice(0, 7); if (s !== bar) { bar = s; got.push(`${u.ram(0xc09e)[0]}@${u.ram(0xc023)[0]}`); } u.run(20); }
  let now = 200, by = 0; const want = S.playOrder(parts).map((x) => { now = M.clamp(now + x.by - by, 40, 250); by = x.by; return `${parts[x.k].pattern}@${now}`; });
  assert.deepEqual(got, want); assert.equal(want.length, 18);
});

test('DDD-5 (emulated): notes, OMNI, program change, song select, the keys\' own notes', opt, () => {
  const writes = (u, bytes) => { u.b.log = []; u.b.wire(bytes); u.run(100); const n = u.b.log.filter((x) => x[0] === 'w').length; u.b.log = null; return n; };
  // a note plays a key when it is the key's note (the voices are written to), on any channel while OMNI is ON
  const u = new K.Unit('ddd5', BOOT), plays = [];
  for (let n = 0; n < 128; n++) if (writes(u, [0x90, n, 100])) plays.push(n);
  assert.deepEqual(plays, T.T.notes.filter(Boolean).sort((a, b) => a - b));
  assert.ok(writes(u, [0x95, 36, 100]) > 0);
  u.key('MODE5', 'F2', 'F2', 'NO'); assert.match(u.text(), /MIDI RECEIVE\s+\| OMNI MODE; {2}OFF/);
  assert.equal(writes(u, [0x95, 36, 100]), 0); assert.ok(writes(u, [0x90, 36, 100]) > 0);
  // the keys send their notes with MIDI TRANSMIT, NOTE at AVAILABLE
  u.key('MODE5', 'F3', 'YES', 'MODE1'); u.b.sent(); u.strength(200);
  for (const c of S.LETTERS) { u.key(c); const n = key(c); assert.equal(hex(u.b.sent()), hex([0x90, n, 0x7f, n, 0]), `key ${c}`); }
  // song select in song mode; a program change is an instrument setting, taken in INST SETTING mode only
  u.key('MODE3'); u.b.wire([0xf3, 17]); u.run(300); assert.match(u.text(), /SONG SELECT.*\| S17-001/);
  u.key('MODE4'); u.b.wire([0xc0, 3]); u.run(300); assert.match(u.text(), /SET SELECT {3}I=3/);
  u.key('MODE1'); u.b.wire([0xc0, 5]); u.run(300); u.key('MODE4'); assert.match(u.text(), /SET SELECT {3}I=3/);
});

test('DDD-5 (emulated): start, stop and continue only with CLOCK at MIDI; then it follows the clock', opt, () => {
  // CLOCK at INTERNAL: Start is not taken
  const v = new K.Unit('ddd5', BOOT); v.b.wire([0xfa]); v.run(300); assert.match(v.text(), /^PTN SELECT/);
  // CLOCK at MIDI: the unit follows the clock through a pattern of two bars, and stands still without it
  const u = new K.Unit('ddd5', BOOT); u.key('F3', '0', '2', 'MODE5', 'F1', 'YES'); assert.match(u.text(), /CLOCK\s+\|\s+"MIDI"/); u.key('MODE1');
  const clocks = (n) => { for (let i = 0; i < n; i++) { u.b.wire([0xf8]); u.run(8); } return u.lcd()[1].slice(0, 6); };
  u.b.wire([0xfa]); u.run(200); assert.match(u.text(), /^PTN PLAY/);
  assert.equal(clocks(48), 'P00-01'); assert.equal(clocks(60), 'P00-02'); assert.equal(clocks(96), 'P00-01'); assert.equal(clocks(96), 'P00-02');
  u.run(3000); assert.equal(u.lcd()[1].slice(0, 6), 'P00-02'); // no clock, no step
  u.b.wire([0xfc]); u.run(300); assert.match(u.text(), /^PTN SELECT/); u.b.wire([0xfb]); clocks(30); assert.match(u.text(), /^PTN PLAY/); u.b.wire([0xfc]); u.run(200);
});

test('DDD-5 (emulated): a dump from the Branch Library: the memory before it is kept, a broken send is told, Put back restores it', opt, async () => {
  const u = unit(), other = M.emptyMemory(L, M.parseMemory(M.decodeDump(unit().ask(M.dumpRequest(L), { quiet: 1500 }), L), L).sets), dump = (m) => M.encodeDump(M.buildMemory(m, L), L);
  const first = structuredClone(other), second = structuredClone(other);
  first.patterns[5] = M.encodePattern({ bars: 1, num: 4, den: 4, name: 'Kept', hits: [{ tick: 0, key: 0, dyn: 15 }] }); second.patterns[6] = M.encodePattern({ bars: 2, num: 4, den: 4, name: 'New', hits: [{ tick: 24, key: 1, dyn: 9 }] });
  const e = bench(u, { cable: (b) => { if (hit && M.kindOf(b, L) === 'data' && ++blocks === 20) { hit(); hit = null; } return b; } }); let hit = null, blocks = 0;
  assert.match(def.sendQuestion(dump(first)).text, /CANCEL\)? empties its memory/);
  assert.deepEqual(await K.fromLibrary(e, def, dump(first)), { refused: 0, unanswered: 0, back: {} }); assert.deepEqual(M.differences(memoryOf(u), M.asKept(first, L), L), []);
  assert.deepEqual(await K.fromLibrary(e, def, dump(second)), { refused: 0, unanswered: 0, back: {} }); assert.deepEqual(M.differences(e.st.before, M.asKept(first, L), L), []);
  // the CANCEL key in the middle of a send
  hit = () => u.cancel();
  const r = await K.fromLibrary(e, def, dump(first)); assert.ok(r.back.lost || r.back.unread, JSON.stringify(r)); assert.ok(M.differences(memoryOf(u), M.asKept(second, L), L).length, 'the unit lost it');
  assert.deepEqual(M.differences(e.st.before, M.asKept(second, L), L), []);
  await def.objects.find((o) => o.key === 'memory').actions.find((a) => a.label === 'Put back').run(e.api);
  assert.deepEqual(M.differences(memoryOf(u), M.asKept(second, L), L), []);
});

test('DDD-5 (emulated): another model in the header is ignored; the unit does not look at the maker and the channel', opt, async () => {
  const u = unit(), request = M.dumpRequest(L), m = M.emptyMemory(L); m.patterns[3] = M.encodePattern({ bars: 1, num: 4, den: 4, swing: 0, flam: 0, name: 'Other', hits: [{ tick: 0, key: 0, dyn: 15, tune: 0, decay: 15 }] });
  await ignoresOthers({ only: 'model', write: M.encodeDump(M.buildMemory(m, L), L), request, send: (m) => { if (m.length === request.length) return u.ask(m, { quiet: 1500 }); u.b.sent(); u.b.wire([...m]); u.run(m.length < 20 ? 250 : 40); return u.b.sent(); } });
});
