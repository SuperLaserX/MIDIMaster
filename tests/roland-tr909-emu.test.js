// Roland TR-909: the editor against the unit's own program, version 4.0 and version 1 (Z:\firmwares\Roland on the emulated
// board, tools/roland/tr). What the unit sends is read, what the editor sends is taken by the unit's own code, played by it and
// changed on its panel. Skips without the programs or tools/ (not in the repository). Against the simulated unit: roland-tr909.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const M = await import('../js/devices/defs/roland-tr909-memory.js');
const S = await import('../js/devices/defs/roland-tr909-model.js');
const TOOL = '../tools/roland/tr/tr909_board.mjs', { Tr909Board, present = () => false } = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : {};
const { bench: open, boardPort, simPort, dumpOver } = await import('./helpers/roland-tr-bench.js');
const def = (await import('../js/devices/defs/roland-tr909.js')).default, T = def._test, { groove } = T;
const { SHUFFLES, FLAM_TIMES } = await import('../js/devices/defs/roland-tr909-details.js');
const u8 = (x) => Uint8Array.from(x), upTo = M.upTo;
let seed = Number(process.env.SEED ?? 5); const rnd = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 12) % n;

/** A pattern of our own: random hits the panel could make. */
function somePattern(p = {}) {
  const steps = upTo(16).map(() => {
    const hits = [], hat = rnd(2) ? M.CLOSED : M.OPEN;
    M.VOICES.forEach(([, , , , kind], v) => { if (rnd(5) || (v !== hat && (v === M.CLOSED || v === M.OPEN))) return; const flam = kind === 'flam' && !rnd(3); hits.push({ v, flam, accent: !flam && (kind === 'flam' || kind === 'level') && !rnd(2) }); });
    return { accent: !rnd(3), extAccent: !rnd(3), hits, ext: upTo(16).filter(() => !rnd(12)) };
  });
  return M.encodePattern({ last: 1 + rnd(16), scale: rnd(4), chain: false, flam: rnd(8), shuffle: rnd(7), ...p, steps });
}
const someTrack = (t, n) => u8([rnd(3) ? 0 : 1 + rnd(254), ...upTo(n).map(() => M.barOf(rnd(48)))]);
function someMemory() {
  const m = M.emptyMemory(); for (let i = 0; i < 96; i += 1 + rnd(3)) m.patterns[i] = somePattern({ chain: !rnd(4) && (i & 15) < 15 });
  m.tracks = [30, 0, 200, 7, 0, 1, 0, 895].map((n, t) => someTrack(t, n)); return m;
}
const settled = (b) => { b.press('track1').run(200); return b.clear(); };

for (const version of ['v4', 'v1']) {
  const opt = { skip: !present(version) }, name = `TR-909 ${version} (emulated)`;
  const unit = (m = null) => new Tr909Board({ version, ram: M.buildMemory(m ?? M.emptyMemory()) }).boot(700);
  const bench = (b, o) => { const x = open(def, boardPort(b), o); return { ...x, b, st: M.stateOf(x.g) }; };
  const memoryOf = (b) => M.parseMemory(b.ram);

  test(`${name}: a dump is its memory, both banks; our send is taken, byte for byte, by its own check`, opt, async () => {
    const m = someMemory(), b = unit(m), x = bench(b);
    await T.readMemory(x.api); assert.deepEqual(M.differences(m, x.st.copy), []); assert.ok(!M.bankDiffers(x.g.objectData.memory.subarray(0, 0x1000), b.ram.subarray(0, 0x1000))); assert.ok(!M.bankDiffers(x.g.objectData.memory.subarray(0x1000), b.ram.subarray(0x1000)));
    assert.ok(x.port.ms < 9000, `read in ${x.port.ms} ms`); assert.equal(x.sent.length, 4); assert.equal(b.iram[0x33] & 0x30, 0x20, 'it ends on bank I');
    // edits on the pages, another change on the unit meanwhile; only the bank that changes is sent
    M.keep(x.st, 'patterns', 95, somePattern()); M.keep(x.st, 'tracks', 5, u8([90, 1, 2, 4])); M.keep(x.st, 'tracks', 7, u8([0])); b.ram[0x1205] ^= 0x10;
    const want = M.merged(x.st, memoryOf(b)), writes = []; b.watch = (a) => { writes.push(a); };
    assert.deepEqual(await T.sendChanges(x.api), []); assert.deepEqual(M.differences(want, memoryOf(b)), []); assert.equal(T.pending(x.api).length, 0);
    assert.ok(writes.filter((a) => a < 0x3000).every((a) => a >= 0x2f86), 'bank I: only its own notes of where it is'); b.watch = null; assert.equal(b.mode, 0x80);
    await T.memory.actions[1].run(x.api); assert.equal(x.said.at(-1), 'Put back.');
    // 896 bars in a bank is what it keeps, and one bank by itself
    const full = M.emptyMemory(); full.tracks[0] = someTrack(0, 500); full.tracks[2] = someTrack(2, 396); x.g.setObjectData('bank', M.buildMemory(full).slice(0, 0x1000)); x.api.key = 'bank';
    const other = memoryOf(b).tracks.slice(0, 4); await T.replaceBank(x.api, 1); assert.match(x.said.at(-1), /the same/); assert.deepEqual(memoryOf(b).tracks, [...other, ...full.tracks.slice(0, 4)]);
    settled(b); assert.deepEqual(memoryOf(b).tracks, [...other, ...full.tracks.slice(0, 4)]);
  });

  test(`${name}: whole messages with a wrong header are not taken`, opt, () => {
    const b = settled(unit(someMemory())), p = boardPort(b), was = Array.from(b.ram), hear = (m, ms = 600) => { p.wire(u8(m)); return p.run(ms).filter((r) => r[0] === 0xf0).map((r) => M.kindOf(r) ?? 'other'); }, other = (m, i, v) => u8(m).map((x, k) => (k === i ? v : x));
    for (const op of [M.OP.rqf, M.OP.wsf]) assert.deepEqual(hear(other(M.word(op), 1, 0x42)).filter((k) => k !== 'other'), [], `another maker, ${op.toString(16)}: at most passed on`);
    // a send that starts well, then a block of another maker, or with the format byte of the other family
    const all = M.sendMessages(M.buildMemory(M.emptyMemory()).subarray(0, M.BANK)), at = [0x100, 0x200]; for (const [what, i, v] of [['another maker', 1, 0x42], ['another format', 3, all[1][3] ^ 3]]) {
      assert.deepEqual(hear(all[0]), ['rqf'], what); const k = [...hear(other(all[1], i, v)), ...hear(all[2])]; assert.ok(!k.includes('pas'), `${what}: ${k}`); hear(M.word(M.OP.rjc)); assert.deepEqual(Array.from(b.ram).slice(...at), was.slice(...at), what);
    }
  });

  test(`${name}: every mode, running, as the simulated unit; bad cables; a lost bank message`, opt, async () => {
    const modes = { play: [], pattern: [['pattern1']], step: [['shift', 'pattern2']], tap: [['shift', 'pattern2'], ['shift', 'tap']], trackwrite: [['shift', 'track1']] }, filledMemory = someMemory(); filledMemory.patterns[0] = somePattern();
    const kinds = (port, m, wait) => { port.wire(m); return port.run(wait).filter((r) => r[0] === 0xf0).map((r) => M.kindOf(r) ?? 'damaged'); };
    for (const [mode, keys] of Object.entries(modes)) for (const running of [false, true]) {
      const b = unit(filledMemory); for (const k of keys) b.press(...k); if (running) b.press('start').run(100); assert.equal(b.running, running, mode);
      const sim = def.simulate(); sim.state.mode = mode; sim.state.running = running; const p = boardPort(b), q = simPort(sim);
      for (const op of [M.OP.rqf, M.OP.wsf]) { const a = kinds(p, M.word(op), 400); assert.deepEqual(a, kinds(q, M.word(op), 400), `${mode} ${running} ${op.toString(16)}`); kinds(p, M.word(M.OP.rjc), 60); kinds(q, M.word(M.OP.rjc), 60); }
      // song select brings the stopped unit where a transfer goes
      const x = bench(b); if (running) await assert.rejects(T.readMemory(x.api), /refused.*STOP\/CONT/); else { await T.readMemory(x.api); assert.deepEqual(M.differences(x.st.copy, memoryOf(b)), []); assert.equal(b.mode, 0x80); }
    }
    const b = unit(filledMemory), x = bench(b); await T.readMemory(x.api);
    // damaged and lost blocks from the unit
    let hurt = 0; x.state.tamper = (m) => { if (M.kindOf(m) === 'dat' && (m[4] & 15) === 6 && hurt++ < 2) { if (hurt === 2) return null; const d = u8(m); d[77] ^= 1; return d; } return m; };
    await T.readMemory(x.api); assert.equal(hurt, 4); assert.deepEqual(M.differences(x.st.copy, memoryOf(b)), []); x.state.tamper = null;
    // damaged, cut and lost blocks to the unit: it ends with the right memory every time
    for (const cut of [(m) => { const d = u8(m); d[99] ^= 1; return d; }, (m) => m.filter((_v, i) => i < 100 || i > 102), () => null]) for (const at of [0, 7, 15]) {
      M.keep(x.st, 'patterns', at * 3 + 48, somePattern()); const want = M.merged(x.st, x.st.copy);
      let once = false; x.state.cable = (m) => { if (M.kindOf(m) !== 'dat' || (m[4] & 15) !== at || once) return m; once = true; return cut(m); };
      assert.deepEqual(await T.sendChanges(x.api), [], `${cut} ${at}`); assert.ok(once); assert.deepEqual(M.differences(memoryOf(b), want), []); x.state.cable = null;
    }
    // the cable fails for good, then Put back
    const was = memoryOf(b); M.keep(x.st, 'patterns', 0, somePattern()); x.state.cable = (m) => (M.kindOf(m) === 'dat' && (m[4] & 15) === 3 ? null : m);
    await assert.rejects(T.sendChanges(x.api), /part old, part new/); x.state.cable = null; await T.memory.actions[1].run(x.api); assert.deepEqual(M.differences(memoryOf(b), was), []);
    // an interface that drops song select: nothing is written to the wrong bank
    const before = M.buildMemory(was); M.keep(x.st, 'patterns', 60, somePattern()); x.state.cable = (m) => (m[0] === 0xf3 ? null : m);
    await assert.rejects(T.sendChanges(x.api), /Song Select/); assert.deepEqual(M.differences(memoryOf(b), M.parseMemory(before)), []);
    // it drops them on the way back only, or loses just the one before the write
    x.state.cable = null; x.state.tamper = (m) => (m[0] === 0xf3 ? null : m); assert.deepEqual(await T.sendChanges(x.api), []); x.state.tamper = null;
    let n = 0; M.keep(x.st, 'patterns', 60, somePattern()); x.state.cable = (m) => (m[0] === 0xf3 && ++n === 3 ? null : m); await assert.rejects(T.sendChanges(x.api), /Song Select/); assert.equal(n, 3);
  });

  test(`${name}: running with external instruments, it refuses every time, with its notes inside the refusal`, opt, async () => {
    let mixed = 0;
    for (const ext of [1, 3, 16]) for (const keys of [[], [['pattern1']], [['shift', 'pattern2']]]) {
      const m = M.emptyMemory(); m.patterns[0] = M.encodePattern({ last: 16, scale: 1, chain: false, flam: 0, shuffle: 0, steps: upTo(16).map(() => ({ accent: false, extAccent: false, hits: [], ext: upTo(ext) })) });
      m.tracks[0] = u8([84, ...upTo(200).map(() => M.barOf(0))]);
      const b = unit(m); for (const k of keys) b.press(...k); b.press('start').run(100); const p = boardPort(b);
      for (let i = 0; i < 40; i++) {
        p.run(61.3 + (i % 7) * 3.1); p.wire(M.word(i & 1 ? M.OP.rqf : M.OP.wsf)); assert.ok(b.running);
        const got = p.run(140).filter((r) => r[0] === 0xf0); assert.deepEqual(got.map((r) => M.kindOf(r)), ['rjc'], `${ext} ${keys} ${i}`); if (got[0].length > 4) mixed++;
      }
      // the editor says so; when the MIDI interface drops such a message, it names both reasons
      const x = bench(b); await assert.rejects(T.readMemory(x.api), /refused.*STOP\/CONT/);
      x.state.tamper = (r) => (r[0] === 0xf0 ? null : r); await assert.rejects(T.readMemory(x.api), /did not answer\. Stop it \(STOP\/CONT\) and check both MIDI cables\.$/);
    }
    assert.ok(mixed > 10, `${mixed} with notes inside`);
  });

  test(`${name}: it plays what the pages show: voices, levels, flams, scale, shuffle, chains, external instruments`, opt, () => {
    const NAMES = ['BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'HC', 'CH', 'OH', 'CC', 'RC'], b = unit();
    // each voice's key number plays it, on every channel after power on
    S.NOTES.forEach((note, v) => { for (const ch of [0, 9]) { b.clear().send(groove.audition({ key: S.PART }, note, 90, { channel: ch })[0]).drain(60); assert.deepEqual([...new Set(b.triggers.map((t) => t[1]))], [NAMES[v]]); } });
    const ms = 60000 / 119.3 / 48 /* (what the unit plays at 120) */, levels = new Map(), near = (x, y) => Math.abs(x - y) < 9, note = (k, l) => (levels.get(k) ?? levels.set(k, new Set()).get(k)).add(l); let hits = 0, ext = 0, flams = 0, merged = 0, early = 0, ties = 0, left = 0;
    for (let round = 0; round < 24; round++) {
      const m = M.emptyMemory(), t = rnd(8), at = (t >> 2) * 48 + rnd(3) * 16 + rnd(13); m.tracks[t] = u8([84, M.barOf(at)]);
      m.patterns[at] = somePattern({ chain: round % 3 === 0, scale: round & 3 }); m.patterns[at + 1] = somePattern();
      const p = S.barPattern(at, (i) => m.patterns[i]), want = p.events.filter((e) => e.note !== undefined).map((e) => ({ ...e, at: e.tick * ms })).sort((x, y) => x.at - y.at);
      if (!want.length) continue;
      const one = p.length - (M.chainOf(at, (i) => m.patterns[i]).length > 1 ? S.barPattern(at + 1, (i) => (i === at ? M.emptyPattern() : m.patterns[i])).length : 0); // ticks of the first pattern of a chain
      const u = unit(m); if (t > 3) u.send([0xf3, 4]).drain(400); u.press('step', `track${(t & 3) + 1}`).run(100); u.clear(); u.press('start').run(p.length * ms + 300); assert.ok(!u.running, 'the track ends by itself');
      const on = []; let data = []; for (const [cy, v] of u.cpu.tx) { if (v >= 0xf8) continue; if (v & 0x80) data = [v]; else { data.push(v); if (data.length === 3) { if (data[2]) on.push([cy / 4000, ...data]); data = [data[0]]; } } }
      const voices = want.filter((e) => e.part === S.PART), outs = want.filter((e) => e.part === S.EXT), trig = u.triggers.map(([a, v, l]) => [a, S.NOTES[NAMES.indexOf(v)], l]);
      const t0 = voices.length && (!outs.length || voices[0].at <= outs[0].at) ? trig[0][0] - voices[0].at : on[0][0] - outs[0].at, leftOn = [...on], totals = new Set(p.events.filter((e) => e.part === S.PART && e.ctl === 'accent').map((e) => e.tick));
      // voice by voice, in time: a hit, and the second hit of a flam after the time the details page names, at the next step at the
      // latest (1/32 with much shuffle). When that step has the same voice, the two are one hit.
      const behindLate = (tick) => { const d = M.decodePattern(m.patterns[tick > one ? at + 1 : at]); return d.scale === 1 && M.lateOf(1, d.shuffle) > 1; };
      const nextStep = (tick) => {
        const base = tick >= one ? one : 0, d = M.decodePattern(m.patterns[base ? at + 1 : at]), len = 48 / M.SCALES[d.scale][1], s = Math.floor((tick - base) / len) + 1;
        const next = base + (s < d.last ? s * len + (s & 1 ? M.lateOf(d.scale, d.shuffle) : 0) : d.last * len);
        return { flam: M.FLAM_MS[d.flam], at: next < p.length ? next * ms : Infinity, accent: totals.has(next), end: next >= p.length ? next * ms : Infinity }; // (behind the track's end comes no step; in its last MIDI clock the total accent is gone)
      };
      for (const n of S.NOTES) {
        const mine = voices.filter((w) => w.note === n), got = trig.filter((x) => x[1] === n), kind = M.VOICES[S.NOTES.indexOf(n)][4]; let due = null;
        const take = (key, at) => { const g = got.shift(); assert.ok(g && near(g[0] - t0, at), `round ${round}: note ${n}, ${key} at ${Math.round(at)}: ${g && Math.round(g[0] - t0)}`); if (key) note(key, g[2]); hits++; return g[0]; };
        // the other side of that tie: the second hit is due just as a step begins, and both the step and the timer play it
        const second = (nextAt) => { const t = take(due.key, due.at); if (due.near && got[0] && got[0][0] - t < 6 && !near(got[0][0] - t0, nextAt)) { got.shift(); ties++; } };
        for (const [k, w] of mine.entries()) {
          let joined = false;
          if (due && due.at < w.at - 5) second(w.at); else if (due) { joined = !(got[1] && near(got[1][0] - t0, w.at) && got[1][0] - got[0][0] < 9); if (!joined) take('', due.at); else merged++; }
          // a tie in the unit's program: another drum's second hit is due just as a flam begins, and that flam can come as one hit.
          // So can a flam behind a step that shuffle makes 20 ms or more late at 1/32 (a few in a hundred)
          const tie = w.flam && (behindLate(w.tick) || voices.some((o) => o.flam && o.note !== n && Math.abs(o.at + nextStep(o.tick).flam - w.at) < 5)) && !(got[1] && near(got[1][0] - got[0][0], Math.min(nextStep(w.tick).flam, nextStep(w.tick).at - w.at)));
          const first = take(joined || tie ? '' : `${kind === 'flam' ? 'drum' : n === 37 || n === 39 ? 'drum1' : n} ${w.vel}${w.vel === 127 && totals.has(w.tick) ? '+' : ''}`, w.at); due = null;
          if (tie) ties++; else if (w.flam) { flams++; const next = nextStep(w.tick); const soon = next.at < first - t0 + next.flam; if (soon) early++; due = { near: Math.abs(next.at - (first - t0 + next.flam)) < 5, key: Math.abs(next.at - (first - t0 + next.flam)) < 5 || first - t0 + next.flam > next.end - 25 ? '' : `flam ${(soon ? next.accent : totals.has(w.tick)) ? 100 : 80}`, at: Math.min(first - t0 + next.flam, next.at) }; }
          if (due && k === mine.length - 1) second(Infinity);
        }
        assert.deepEqual(got, [], `round ${round}: more than the page shows`);
      }
      for (const w of outs) { const i = leftOn.findIndex(([a, s, n]) => s === 0x9a && n === w.note && near(a - t0, w.at));
        // a chained pattern that begins with the note of the late last step before it (1/32, most shuffle): the unit leaves it out
        if (i < 0 && w.tick === one && outs.some((o) => o.note === w.note && o.at < w.at && w.at - o.at < 35)) { left++; continue; }
        assert.ok(i >= 0, `round ${round}: external ${w.note} at ${Math.round(w.at)} is not sent`); const [[, , , v]] = leftOn.splice(i, 1); assert.equal(v > 64, w.vel > 64); ext++; }
      assert.deepEqual(leftOn, []);
    }
    assert.ok(hits > 250 && ext > 100 && flams > 20, `${hits} ${ext} ${flams}`); if (process.env.SHOW) console.log(version, JSON.stringify({ seed: process.env.SEED ?? 5, hits, ext, flams, merged, early, ties, left })); assert.ok(ties < 4, `${ties} ties`);
    const l = (k) => { const s = [...levels.get(k)]; assert.equal(s.length, 1, `${k}: ${s}`); return s[0]; }, up = (...k) => k.map(l).reduce((a, x) => { assert.ok(x > a, k.join()); return x; });
    up('drum 80', 'drum 100', 'drum 127', 'drum 127+'); assert.equal(l('drum 127'), l('flam 80')); up('flam 80', 'flam 100'); up('42 80', '42 100'); up('42 80', '42 127', '42 127+'); for (const k of ['drum1', 46, 49, 51]) up(`${k} 80`, `${k} 100`);
  });

  test(`${name}: what the panel sets is what the pages show`, opt, async () => {
    const b = unit(), x = bench(b), read = async () => { await T.readMemory(x.api); return x.st.copy; };
    const write = (...keys) => { b.press('shift', 'pattern1').run(60); b.press('start').run(100); for (const k of keys) b.press(...k).run(60); b.press('stop').run(100); }, first = async () => M.decodePattern((await read()).patterns[0]), keyOf = (label) => Number(label.match(/\d+/)[0]);
    for (const [i, label] of [...SHUFFLES.slice(1), SHUFFLES[0]]) { write(['shuffle', keyOf(label)]); assert.equal((await first()).shuffle, i); }
    for (const [i, label] of FLAM_TIMES) { write(['shuffle', keyOf(label)]); assert.equal((await first()).flam, i); }
    // hits: INSTRUMENT SELECT with the keys the pages name, then step 3 once (normal) and twice (accent)
    for (const [v, [, keys, , , kind]] of M.VOICES.entries()) {
      const k = keys.split(/\D+/).map(Number), sel = v === M.OPEN ? k : [k[0]]; write(['clear', 1]); b.press('shift', 'pattern1').run(60); b.press('clear', 1).run(60);
      write(['inst', ...sel], [3]); assert.deepEqual((await first()).steps[2].hits, [{ v, accent: false, flam: false }]);
      if (kind === 'flam' || kind === 'level') { write(['inst', ...sel], [3]); assert.deepEqual((await first()).steps[2].hits, [{ v, accent: true, flam: false }]); }
      if (kind === 'flam') { write(['inst', ...sel], [3]); write(['inst', ...k], [3]); assert.deepEqual((await first()).steps[2].hits, [{ v, accent: false, flam: true }]); }
    }
    write(['inst', 'enter'], [5]); assert.ok((await first()).steps[4].accent); write(['last', 12]); assert.equal((await first()).last, 12);
    const scales = new Set(); for (let i = 0; i < 4; i++) { write(['scale']); scales.add((await first()).scale); } assert.equal(scales.size, 4);
    // an external instrument: SHIFT + EXT INST, INSTRUMENT SELECT with its key
    b.press('shift', 'pattern1').run(60); b.press('shift', 'ext').run(60); b.press('start').run(100); b.press('inst', 11).run(60); b.press(7).run(60); b.press('stop').run(100); assert.deepEqual((await first()).steps[6].ext, [10]);
    // chains, tracks and a track's tempo, in bank II
    b.press('track1').run(60); b.press('shift', 'bank2').run(60); b.press('shift', 'pattern2').run(60); b.set(3, 1); b.run(60); b.set(5, 1); b.run(60); b.press('enter'); b.set(3, 0); b.set(5, 0); b.run(100);
    let c = await read(); assert.deepEqual(M.chainOf(48 + 16 + 3, (n) => c.patterns[n]), [66, 67, 68]); assert.equal(M.patternName(66), 'II-2:3');
    b.press('track1').run(60); b.press('shift', 'bank2').run(60); b.press('shift', 'track2').run(60); for (const [g, k] of [[1, 5], [3, 16]]) { b.press(`pattern${g}`); b.press(k); b.press('enter').run(60); } b.press('track2').run(100); b.adc[0] = 0x60; b.run(100); b.press('step', 'enter').run(200);
    c = await read(); assert.deepEqual(S.trackModel(5, c.tracks[5]).steps.map((s) => M.patternName(s.pattern)), ['II-1:5', 'II-3:16']); assert.ok(M.tempoOfTrack(c.tracks[5]) > 37); assert.equal(M.trackName(5), 'II-2');
    // the channels, as the setup list and the notes name the buttons; TEMPO MODE
    b.press('track1').run(60); b.press('shuffle', 3).run(60); const played = (ch) => { b.clear().send([0x90 | ch, 36, 90]).drain(50); return b.triggers.length; }; assert.deepEqual([played(2), played(9)], [1, 0]);
    b.press('last', 4).run(60); assert.equal(b.iram[0x3c], 3); b.press('shift', 'tempoMode').run(60); assert.equal(b.iram[0x63] & 3, 1);
  });

  test(`${name}: a complete dump, with the app's own code, holds both banks`, opt, async () => {
    const m = someMemory(), results = await dumpOver(def, boardPort(unit(m))), msgs = results.flatMap((r) => r.messages);
    assert.deepEqual(results.map((r) => r.count), [16, 16]); assert.deepEqual(M.differences(M.parseMemory(def.libraryItems(msgs)[0].data), m), []);
    // an interface that drops song select: said, not saved in silence
    const said = []; await dumpOver(def, boardPort(unit(m)), { cable: (x) => (x[0] === 0xf3 ? null : x), onError: (e) => said.push(e.message) }); assert.match(said.join(), /Both memory banks read the same/);
  });

  test(`${name}: a memory cartridge: ENTER in Track Play selects it; then it is read, and a send is refused`, opt, async () => {
    const own = someMemory(), cart = someMemory(), b = new Tr909Board({ version, ram: M.buildMemory(own), cartridge: M.buildMemory(cart) }).boot(700), x = bench(b), held = Uint8Array.from(b.cart);
    b.press('track1').run(100); await T.readMemory(x.api); assert.deepEqual(M.differences(x.st.copy, own), []); // inserted only
    b.press('enter').run(100); await T.readMemory(x.api); assert.deepEqual(M.differences(x.st.copy, cart), []);
    M.keep(x.st, 'patterns', 3, somePattern()); await assert.rejects(T.sendChanges(x.api), /refused/); assert.deepEqual(M.differences(M.parseMemory(b.cart), M.parseMemory(held)), []); assert.deepEqual(M.differences(memoryOf(b), own), []);
    b.press('track1').run(60); b.press('enter').run(100); await T.readMemory(x.api); assert.deepEqual(M.differences(x.st.copy, own), []);
  });

  test(`${name}: a file from the Branch Library, sent as the page sends it`, opt, async () => {
    const m = someMemory(), b = unit(), port = boardPort(b), x = bench(b), image = M.buildMemory(m), entry = [...M.dataMessages(image.subarray(0, 0x1000)), ...M.dataMessages(image.subarray(0x1000))];
    const msgs = def.tidySend(entry); let refused = 0;
    for (const raw of msgs) {
      const wait = def.awaitOnSend(raw, x.g.ctx); port.wire(raw); let got = null;
      for (let t = 0; wait && !got && t < wait.timeout; t += 5) got = port.run(5).find(wait.answer) ?? null;
      if (wait && !(got && wait.ok(got))) refused++; if (!wait) port.run(raw.length * 0.32 + 2 + def.gapAfter(raw));
    }
    assert.equal(refused, 0); assert.deepEqual(M.differences(m, memoryOf(b)), []);
  });
}
