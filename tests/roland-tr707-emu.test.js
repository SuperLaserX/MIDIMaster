// Roland TR-707 / TR-727: the editor against the units' own programs (Z:\firmwares\Roland on the emulated board,
// tools/roland/tr). What the unit sends is read, what the editor sends is taken by the unit's own code, played by it and
// changed on its panel. Skips without the programs or tools/ (not in the repository). Against the simulated unit: roland-tr707.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { step as nextSeed } from './helpers/random.js';
const M = await import('../js/devices/defs/roland-tr707-memory.js');
const S = await import('../js/devices/defs/roland-tr707-model.js');
const TOOL = '../tools/roland/tr/tr707_board.mjs', { Tr707Board, present = () => false } = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : {};
const { bench: open, boardPort, simPort } = await import('./helpers/roland-tr-bench.js');
const DEFS = { tr707: (await import('../js/devices/defs/roland-tr707.js')).default, tr727: (await import('../js/devices/defs/roland-tr727.js')).default };
const u8 = (x) => Uint8Array.from(x), upTo = M.upTo;
let seed = 5; const rnd = (n) => ((seed = nextSeed(seed)) >> 12) % n;

/** A pattern of our own: random hits the panel could make. */
function somePattern(p = {}) {
  const chance = 5, steps = upTo(16).map(() => {
    const hits = [];
    for (const pair of [[0, 1], [2, 3], [4], [5], [6], [7, 8], [9, 10], [11, 13], [14], [15]]) if (!rnd(chance)) { const key = pair[rnd(pair.length)]; hits.push({ key, flam: M.FLAMS.includes(key) && !rnd(3) }); }
    return { accent: rnd(3), hits };
  });
  return M.encodePattern({ last: 1 + rnd(16), scale: rnd(4), chain: false, flam: 1 + rnd(4), shuffle: rnd(5), ...p, steps });
}
function someMemory() {
  const m = M.emptyMemory(); for (let i = 0; i < 64; i += 1 + rnd(3)) m.patterns[i] = somePattern({ chain: !rnd(4) });
  m.tracks = [30, 0, 200, 7].map((n) => u8(upTo(n).map(() => rnd(64)))); return m;
}

for (const [model, def] of Object.entries(DEFS)) {
  const opt = { skip: !present(model) }, T = def._test, { groove } = T, name = T.T.name;
  const unit = (m = null) => { const b = new Tr707Board(model).boot(); if (m) b.ram.set(M.buildMemory(m)); return b; };
  const bench = (b, o) => { const x = open(def, boardPort(b), o); return { ...x, b, st: M.stateOf(x.g) }; };

  test(`${name} (emulated): a dump is its memory; our send is taken, byte for byte, by its own check`, opt, async () => {
    const m = someMemory(), b = unit(m), x = bench(b), whole = b.memory;
    await T.readMemory(x.api); assert.deepEqual(x.g.objectData.memory, whole); assert.deepEqual(M.differences(m, x.st.copy), []);
    assert.ok(x.port.ms < 8000, `read in ${x.port.ms} ms`); assert.ok(x.sent.length === 1);
    // edits on the pages, another change on the unit meanwhile
    M.keep(x.st, 'patterns', 63, somePattern()); M.keep(x.st, 'tracks', 1, u8([1, 2, 3])); M.keep(x.st, 'tracks', 2, u8([])); b.ram[0x205] ^= 0x10;
    const want = M.merged(x.st, M.parseMemory(b.memory));
    assert.deepEqual(await T.sendChanges(x.api), []); assert.deepEqual(M.differences(want, M.parseMemory(b.memory)), []); assert.deepEqual(b.memory, M.buildMemory(want));
    assert.equal(b.ram[0xf00], unit().ram[0xf00], 'the MIDI channel stays'); assert.equal(b.mode, 0x0c); assert.equal(T.pending(x.api).length, 0);
    await T.memory.actions[1].run(x.api); assert.equal(x.said.at(-1), 'Put back.');
    // 998 bars in all is what it keeps
    const full = M.emptyMemory(); full.tracks = [u8(Array(500).fill(17)), u8([]), u8(Array(498).fill(3)), u8([])]; x.g.setObjectData('memory', M.buildMemory(full));
    await T.memory.actions[0].run(x.api); assert.match(x.said.at(-1), /the same/); assert.deepEqual(M.parseMemory(b.memory).tracks, full.tracks);
  });

  test(`${name} (emulated): whole messages with a wrong header are not taken`, opt, () => {
    const b = unit(someMemory()), p = boardPort(b), was = Array.from(b.ram), hear = (m, ms = 600) => { p.wire(u8(m)); return p.run(ms).filter((r) => r[0] === 0xf0).map((r) => M.kindOf(r) ?? 'other'); }, other = (m, i, v) => u8(m).map((x, k) => (k === i ? v : x));
    for (const op of [M.OP.rqf, M.OP.wsf]) assert.deepEqual(hear(other(M.word(op), 1, 0x42)), [], `another maker, ${op.toString(16)}`);
    // a send that starts well, then a block of another maker, or with the format byte of the other family
    const all = M.sendMessages(M.buildMemory(M.emptyMemory())), at = [0x100, 0x200]; for (const [what, i, v] of [['another maker', 1, 0x42], ['another format', 3, all[1][3] ^ 3]]) {
      assert.deepEqual(hear(all[0]), ['rqf'], what); const k = [...hear(other(all[1], i, v)), ...hear(all[2])]; assert.ok(!k.includes('pas'), `${what}: ${k}`); hear(M.word(M.OP.rjc)); assert.deepEqual(Array.from(b.ram).slice(...at), was.slice(...at), what);
    }
  });

  test(`${name} (emulated): refusals and silence, as the simulated unit; bad cables`, opt, async () => {
    const modes = [['play', []], ['pattern', [['pattern']]], ['step write', [['pattern'], ['shift', 'pattern']]], ['track write', [['shift', 'track']]]];
    const rq = [M.word(M.OP.rqf), M.word(M.OP.wsf)], kinds = (port, m, wait) => { port.wire(m); const k = port.run(wait).map((r) => M.kindOf(r) ?? 'damaged'); for (let i = 0; i < 3; i++) { port.wire(M.word(M.OP.rjc)); port.run(60); } return k; };
    for (const [mode, keys] of modes) for (const running of mode === 'play' ? [false, true] : [false]) {
      const b = unit(someMemory()); for (const k of keys) b.press(...k); if (running) b.press('start').run(100);
      const sim = def.simulate(); sim.state.mode = mode; sim.state.running = running;
      for (const m of rq) assert.deepEqual(kinds(boardPort(b), m, 600), kinds(simPort(sim), m, 600), `${mode} ${running} ${m[2].toString(16)}`);
    }
    const b = unit(someMemory()), x = bench(b); await T.readMemory(x.api);
    b.press('pattern'); await assert.rejects(T.readMemory(x.api), /did not answer.*TRACK PLAY/); b.press('track');
    b.press('start').run(100); await assert.rejects(T.readMemory(x.api), /refused/); b.press('stop').run(100);
    // damaged and lost blocks from the unit
    let hurt = 0; x.state.tamper = (m) => { if (M.kindOf(m) === 'dat' && (m[4] & 15) === 6 && hurt++ < 2) { if (hurt === 2) return null; const d = u8(m); d[77] ^= 1; return d; } return m; };
    await T.readMemory(x.api); assert.equal(hurt, 3); assert.deepEqual(x.g.objectData.memory, b.memory); x.state.tamper = null;
    // damaged, cut and lost blocks to the unit: it ends with the right memory every time
    for (const cut of [(m) => { const d = u8(m); d[99] ^= 1; return d; }, (m) => m.filter((_v, i) => i < 100 || i > 102), () => null]) for (const at of [0, 7, 14]) {
      M.keep(x.st, 'patterns', at * 4, somePattern()); const want = M.merged(x.st, x.st.copy);
      let once = false; x.state.cable = (m) => { if (M.kindOf(m) !== 'dat' || (m[4] & 15) !== at || once) return m; once = true; return cut(m); };
      assert.deepEqual(await T.sendChanges(x.api), [], `${cut} ${at}`); assert.ok(once); assert.deepEqual(b.memory, M.buildMemory(want)); x.state.cable = null;
    }
    // the cable fails for good, then Put back
    const was = b.memory; M.keep(x.st, 'patterns', 0, somePattern()); x.state.cable = (m) => (M.kindOf(m) === 'dat' && (m[4] & 15) === 3 ? null : m);
    await assert.rejects(T.sendChanges(x.api), /part old, part new/); x.state.cable = null; await T.memory.actions[1].run(x.api); assert.deepEqual(b.memory, was);
  });

  test(`${name} (emulated): it plays what the pages show: keys, accents, scale, shuffle, chains, tracks`, opt, () => {
    // each key's note plays the voice its step plays
    const b = unit(), bit = { 0x63fe: 1, 0x63fd: 2, 0x63bf: 0x40, 0x637f: 0x80, 0x63df: 0x20 }, base = M.emptyMemory(); base.tracks[0] = u8([0]);
    const hitOf = () => { const a = [...new Set(b.triggers.map((t) => t[1]))].filter((v) => v !== 0x63ff); assert.equal(a.length, 1); return [a[0], b.select & (bit[a[0]] ?? 0)].join(); }, seen = new Set();
    for (const k of M.KEYS) {
      const rec = S.patternBytes(T.T, { length: 16, events: [{ part: 'R', tick: 0, note: T.T.notes[k], vel: 80 }] }, M.emptyPattern()).data;
      b.ram.set(M.buildMemory({ ...base, patterns: base.patterns.map((r, i) => (i ? r : rec)) }));
      b.press('track').run(30); b.clear().press('start').run(200); const step = hitOf(); b.run(1900); assert.ok(!b.running); // (the track ends by itself)
      for (const [on, off] of [groove.audition(null, T.T.notes[k], 90, { channel: 9 })]) { b.clear().send(on).drain(60); assert.equal(hitOf(), step, `key ${k + 1}`); b.send(off).drain(20); }
      seen.add(step); b.press('track').run(50);
    }
    assert.equal(seen.size, 15);
    // whole patterns: on one unit its triggers, on another its own notes (key message transmit: then its voices are silent)
    const loud = unit(), u = unit(); u.set('shift', 1); u.run(60); u.set('shuffle', 1); u.run(60); u.press('inst'); u.set('shuffle', 0); u.run(60); u.set('shift', 0); u.run(600); loud.run(600);
    const bitsOf = (note) => { const k = T.T.notes.indexOf(note), [n, bit] = M.VOICES[k]; return n === 2 ? bit << 6 : bit; }, snare = [T.T.notes[2], T.T.notes[3]], ms = 60000 / 120 / 24, near = (x, y) => Math.abs(x - y) < 12;
    const levels = new Map(), note = (map, k, v) => (map.get(k) ?? map.set(k, new Set()).get(k)).add(v); let hits = 0, waits = [];
    for (let round = 0; round < 24; round++) {
      const m = M.emptyMemory(), g = rnd(4) * 16, at = g + rnd(13);
      m.patterns[at] = somePattern({ chain: round % 3 === 0, scale: round & 3 }); m.patterns[at + 1] = somePattern(); m.tracks[0] = u8([at]);
      const p = S.barPattern(T.T, at, (i) => m.patterns[i]), want = p.events.filter((e) => e.note !== undefined).map((e) => ({ ...e, at: e.tick * ms })).sort((x, y) => x.at - y.at);
      const flams = want.filter((e) => e.flam), second = (t, of) => flams.some((e) => of(e) && t > e.at && t - e.at < 75);
      if (!want.length) continue;
      for (const c of [u, loud]) { c.ram.set(M.buildMemory(m)); c.press('track').run(60); c.clear(); c.press('start').run(p.length * ms + 300); assert.ok(!c.running, 'the track ends by itself'); }
      const on = []; let status = 0, data = [];
      for (const [cy, v] of u.cpu.tx) { if (v >= 0xf8) continue; if (v & 0x80) { status = v; data = []; } else { data.push(v); if (data.length === 2) { if ((status & 0xf0) === 0x90 && data[1]) on.push([cy / 1000, data[0]]); data = []; } } }
      const trig = loud.triggers.filter((t) => t[1] !== 0x63ff).map(([cy, a, , level]) => [cy / 1000, ~a & 0x3ff, level]);
      const t0 = on[0][0] - want[0].at, t1 = trig[0][0] - want[0].at, told = on.map(([t, n]) => [t - t0, n]), left = [...told];
      for (const w of want) {
        const where = `round ${round}: note ${w.note} at ${Math.round(w.at)}`, hit = trig.find(([t, bits]) => near(t - t1, w.at) && bits & bitsOf(w.note)); assert.ok(hit, `${where} is not played`);
        if (!second(w.at - 12, () => true)) note(levels, w.vel, hit[2]);
        hits++;
        // (it leaves a snare's note out, or sends the other snare's, where a step has a flam)
        const i = left.findIndex(([t, n]) => n === w.note && near(t, w.at)); if (i < 0) { assert.ok(snare.includes(w.note) && flams.some((e) => e.tick === w.tick), `${where} is not sent`); continue; }
        left.splice(i, 1);
      }
      for (const [t, bits] of trig) for (let bit = 1; bit < 0x400; bit <<= 1) if (bits & bit) assert.ok(want.some((e) => bitsOf(e.note) === bit && near(t - t1, e.at)) || second(t - t1, (e) => bitsOf(e.note) === bit), `round ${round}: voice ${bit} at ${Math.round(t - t1)} is not on the page`);
      // (at the end of a track the unit is on its first step again: a flam there leaves its second note for the next start)
      for (const [t, n] of left) assert.ok((t < want[0].at + 75 && waits.includes(n)) || second(t, (e) => e.note === n || (snare.includes(n) && snare.includes(e.note))) || (snare.includes(n) && want.some((e) => t > e.at - 12 && t - e.at < 75 && snare.includes(e.note) && flams.some((f) => f.tick === e.tick))), `round ${round}: note ${n} at ${Math.round(t)} is not on the page`);
      waits = flams.filter((e) => e.at === 0).map((e) => e.note);
    }
    assert.ok(hits > 200, `${hits}`); assert.deepEqual(S.VEL.map((x) => levels.get(x).size), [1, 1, 1]);
    const l = S.VEL.map((x) => [...levels.get(x)][0]); assert.ok(l[0] < l[1] && l[1] < l[2], l.join());
  });

  test(`${name} (emulated): what the panel sets is what the pages show`, opt, async () => {
    const b = unit(), x = bench(b); await T.readMemory(x.api); const read = async () => { b.press('track').run(60); await T.readMemory(x.api); return M.decodePattern(x.st.copy.patterns[0]); };
    // PATTERN, step write, pattern A1
    const { SHUFFLES, FLAM_TIMES } = await import('../js/devices/defs/roland-tr707-details.js');
    const feel = async (key) => { b.press('pattern').run(60); b.press('shift', 'pattern').run(60); b.press('shuffle', key).run(60); return read(); };
    for (const [i, label] of SHUFFLES.slice(1)) assert.equal((await feel(Number(label.match(/\d+/)[0]))).shuffle, i);
    for (const [i, label] of FLAM_TIMES.slice(1)) assert.equal((await feel(Number(label.match(/\d+/)[0]))).flam, i);
    assert.equal((await feel(1)).shuffle, 0); assert.equal((await feel(9)).flam, 0);
    b.press('pattern').run(60); b.press('shift', 'pattern').run(60); b.press('last', 12).run(60); assert.equal((await read()).last, 12);
    // SCALE steps through the lamps: each one once
    const scales = new Set(); for (let i = 0; i < 4; i++) { b.press('pattern').run(60); b.press('shift', 'pattern').run(60); b.press('scale').run(60); scales.add((await read()).scale); } assert.equal(scales.size, 4);
  });
}
