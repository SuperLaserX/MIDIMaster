// JoMoX XBase 999 and 888 against their own OS (1.45, 1.13), run in an emulator (tools/jomox/xbase999.mjs): the display's
// texts, the controllers, storing a kit, a bank sent back, patterns as the units play them. Skipped where the OS files are
// not there (re/jomox). The boot ROM is in no file, so what only it does (sending a bank) is not checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import def999 from '../js/devices/defs/jomox-xbase999.js';
import def888 from '../js/devices/defs/jomox-xbase888.js';
import * as M from '../js/devices/defs/jomox-xbase999-memory.js';
import * as G from '../js/devices/defs/jomox-xbase999-groove.js';
import { PRODUCT } from '../js/devices/defs/jomox-xbase999-sim.js';
import { readParam, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const emu = await import('../tools/jomox/xbase999.mjs').catch(() => null);
const { REC, H } = M, KIT = 7, K = 0x8020 + KIT * 49;
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const wordsOf = (d) => Uint16Array.from({ length: d.length / 2 }, (_, i) => d[2 * i] | d[2 * i + 1] << 8);
const bytesOf = (w) => Uint8Array.from(Array.from(w).flatMap((v) => [v & 255, v >> 8]));
/** A unit switched on with banks of our own. */
function start(unit, banks = [0, 1, 2, 3].map((n) => M.initBank(unit, n))) {
  const x = new emu.XBase999({ unit });
  banks.forEach((b, i) => x.banks[i].set(wordsOf(b), 0x8020));
  assert.ok(x.up());
  return x;
}
const kitAt = (x, a) => bytesOf(x.banks[0].slice(a, a + REC / 2));
const bankAt = (x, n) => bytesOf(x.banks[n].slice(0x8020));
let seed = 1; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const INS = { kick: 1, snare: 2, lotom: 3, hitom: 4, hihat: 5, clap: 6, rim: 7, crash: 8, ride: 9, lfo: 10, filter: 11 };

for (const [unit, def] of [[999, def999], [888, def888]]) {
  const skip = !emu?.haveImage(unit), { X } = def._test, product = PRODUCT[unit], junk = [H(0x22), ...(unit === 888 ? [H(0x26)] : [])], halves = new Set(X.SOUNDS.filter((p) => !p.options && !p.bits).map((p) => p.at)), N = `XBase ${unit} emulated`;

  test(`${N}: each kit setting is where the display shows it, with the display's text`, { skip }, () => {
    const x = start(unit), root = x.save(), checked = new Set();
    for (const [part, ins] of Object.entries(INS)) {
      const own = X.SOUNDS.filter((p) => p.part === part && p.shown);
      if (!own.length) continue;
      x.load(root); x.midi([0xb0, 32, 0, 0xc0, KIT]);
      x.reg(0, 0xd3, ins); x.reg(1, 0x8a, ins < 9 ? 1 << (ins - 1) : 0); x.reg(1, 0x8b, ins >= 9 ? 1 << (ins - 9) : 0); // the instrument's button
      x.key(0x82, 0x19);
      for (let page = 0, st = x.save(); page < 20 && own.some((p) => !checked.has(p.key)); page++) {
        const line = x.text.slice(25, 41);
        for (const half of [0, 1]) {
          const p = own.find((q) => !checked.has(q.key) && line.slice(8 * half, 8 * half + 8).trimStart().startsWith(q.shown));
          if (!p) continue;
          checked.add(p.key);
          const max = p.max ?? 0, values = p.options ? p.options.map(([v]) => v) : [0, 1, 2, max >> 1, max - 1, max];
          for (const v of values) {
            const d = M.initKit(unit), m = (1 << (p.bits ?? 8)) - 1 << (p.shift ?? 0);
            d[p.at] = p.write ? p.write(d[p.at], v) : d[p.at] & ~m | v << (p.shift ?? 0);
            x.load(st); x.banks[0].set(wordsOf(d), K); x.midi([0xc0, KIT]); x.key(0x82, 0x1e); x.key(0x82, 0x1f);
            const seen = x.text.slice(25 + 8 * half, 33 + 8 * half).trimStart().slice(p.shown.length).trim();
            const want = p.options ? p.options.find(([o]) => o === v)[1].split(' ')[0] : (p.format?.(v) ?? String(v)).replace(/\.5$/, '').padStart(3, '0');
            assert.equal(seen, want, `${p.key} ${v}`);
          }
        }
        x.load(st); x.key(0x82, 0x1f); st = x.save();
      }
      eq(own.filter((p) => !checked.has(p.key)).map((p) => p.key), [], 'settings no page shows');
    }
  });

  test(`${N}: every controller changes the kit as the editor has it, and no others do`, { skip }, () => {
    const x = start(unit); x.midi([0xb0, 32, 0, 0xc0, KIT]);
    const root = x.save(), used = new Set(X.SOUNDS.map((p) => p.cc)), wrong = [];
    for (let cc = 1; cc < 120; cc++) {
      if (cc === 32) continue;
      for (const v of used.has(cc) && [62, 63, 70, 75, 76, 79, 80, 93, 107].includes(cc) ? Array.from({ length: 128 }, (_, i) => i) : [0, 1, 9, 64, 126, 127]) {
        if (cc === 62 && v >= 64) continue; // stores
        // the sounds that play are in the processor: storing shows them
        x.load(root); const d = kitAt(x, K); x.midi([0xb0, cc, v, 0xb0, 62, 64]);
        const now = kitAt(x, K); X.applyController(d, cc, v);
        // where the knob already stands there the editor keeps the half step; storing also writes a byte or two that nothing reads
        const off = [...now].flatMap((b, i) => (b === d[i] || junk.includes(i) || (halves.has(i) && b >> 1 === d[i] >> 1) ? [] : [`byte ${i} is ${b}, not ${d[i]}`]));
        if (off.length) wrong.push(`${cc} ${v}: ${off}`);
      }
    }
    eq(wrong, []);
  });

  test(`${N}: a kit sent and stored`, { skip }, () => {
    const x = start(unit), d = M.initKit(unit);
    for (const p of X.SOUNDS) { const v = p.options ? p.options[rnd(p.options.length)][0] : rnd((p.max ?? 255) + 1), m = (1 << (p.bits ?? 8)) - 1 << (p.shift ?? 0); d[p.at] = p.write ? p.write(d[p.at], v) : d[p.at] & ~m | v << (p.shift ?? 0); }
    const sent = def._test.kit.slots.store(1, 5, { channel: 0, loaded: new Set() }, d);
    x.midi(sent.flat()); x.idle();
    const want = M.initKit(unit); for (const m of X.controllers(d, { channel: 0 })) X.applyController(want, m[1], m[2]);
    const got = kitAt(x, 0x8020 + 133 * 49), whole = (k) => [...k].map((b, i) => (junk.includes(i) ? 0 : halves.has(i) ? b >> 1 : b));
    eq(whole(got), whole(want));
    // what has a controller arrived but for the half steps
    for (const p of X.SOUNDS.filter((q) => q.cc)) assert.equal(X.controllerOf(p, got)[2], X.controllerOf(p, d)[2], p.key);
  });

  test(`${N}: a bank is taken only after Bload, into the bank of the chosen pattern`, { skip }, () => {
    const next = [0, 1, 2, 3].map((n) => { const b = M.initBank(unit, n); for (let i = 0; i < b.length; i += 97) b[i] ^= 0x35; return b; });
    for (const n of [0, 2]) {
      const x = start(unit), before = [0, 1, 2, 3].map((i) => bankAt(x, i)), pick = M.selectPattern(n * 16).flat(), raw = [...M.dumpOf(next[n], product, n)];
      x.midi(pick); x.midi(raw);
      [0, 1, 2, 3].forEach((i) => assert.equal(Buffer.compare(bankAt(x, i).subarray(0, M.SETTINGS), before[i].subarray(0, M.SETTINGS)), 0, 'not armed: nothing changes'));
      x.key(0x82, 0x1a); for (let i = 0; i < 3; i++) x.key(0x82, 0x1f);
      x.key(0x82, 0x2c); assert.match(x.text, /RDY/);
      x.midi(raw);
      for (const i of [0, 1, 2, 3]) {
        const a = bankAt(x, i), b = i === n ? next[n] : before[i], off = [];
        for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) off.push(k);
        assert.ok(off.every((k) => k >= M.SETTINGS), `bank ${i + 1}: ${off.length} bytes differ, from ${off[0]}`);
      }
    }
  });

  test(`${N}: the request with the channel byte is taken, the manual's shorter one is not`, { skip }, () => {
    const x = start(unit), ask = (m) => { x.reg(0, 0x67, 0); x.midi(m); return x.reg(0, 0x67) & 0x80; }, m = M.request(product, 0);
    assert.equal(ask([...m.slice(0, 4), 0xf7]), 0); assert.equal(ask(m), 0x80);
  });

  test(`${N}: the notes that play each instrument in Split Mode SM1`, { skip }, () => {
    const x = start(unit), root = x.save(), got = {}; // registers A2 and A3: an instrument's bit once its note came
    for (let n = 30; n < 60; n++) { x.load(root); x.reg(1, 0xa2, 0); x.reg(1, 0xa3, 0); x.midi([0x90, n, 100]); const v = x.reg(1, 0xa2) | x.reg(1, 0xa3) << 8; if (v) got[n] = Math.log2(v); }
    const want = { 44: 4, 50: 8, 53: 9 }; for (const [note, , key] of G.ROWS) want[note] = M.DRUMS.indexOf(key);
    for (const [n, i] of Object.entries(got)) assert.equal(i, want[n], `note ${n}`);
    assert.ok(Object.keys(got).length >= 8, Object.keys(got).join()); // the open HiHat leaves no bit
  });

  test(`${N}: the settings of a bank, as the display shows them after power-on`, { skip }, () => {
    const show = (change, keys) => { const b = M.initBank(unit), s = M.initSettings(); change(s); b.set(s, M.SETTINGS); const x = start(unit, [b, ...[1, 2, 3].map((n) => M.initBank(unit, n))]); for (const [c, k] of keys) x.key(c, k); return x.text; };
    const text = (key, s) => { const p = X.SETTINGS.find((q) => q.key === key), v = readParam(s, p); return p.options?.find(([o]) => o === v)[1] ?? p.format(v); }, midi = (right) => [[0x82, 0x1a], ...Array(right).fill([0x82, 0x1f])];
    const row = (key, change, keys, pattern) => { const s = M.initSettings(); change(s); assert.match(show(change, keys), pattern(text(key, s)), `${key}`); };
    for (const v of [0, 5, 15]) { row('rx', (s) => { s[0] = v; }, midi(0), (t) => new RegExp(`RcvCh${t}`)); row('tx', (s) => { s[1] = v; }, midi(0), (t) => new RegExp(`TxmCh${t}`)); }
    for (const v of [1, 82, 200]) row('tempo', (s) => { s[H(2)] = v; }, [], (t) => new RegExp(`B${t.slice(0, 2)}`));
    for (const v of [0, 63]) row('pattern', (s) => { s[2 * 13] = v; }, [], (t) => new RegExp(`Perf${t}`));
    for (const v of [0, 7, 255]) row('kit', (s) => { s[6] = v; }, [], (t) => new RegExp(`Init +${t}`));
    for (const [v, t] of [[0xf9, 'Perf'], [0xfa, 'P'], [0xfd, 'Song']]) assert.match(show((s) => { s[4] = v; }, []), new RegExp(t));
  });

  test(`${N}: patterns play as the page shows them`, { skip }, () => {
    // the Ride goes out as 53, which plays it as 52 does; every drum goes out at velocity 127, accent or not
    for (let round = 0; round < 12; round++) {
      const banks = [0, 1, 2, 3].map((n) => M.initBank(unit, n)), d = M.initPattern(unit), scale = round & 3, T = M.SCALES[scale].ticks, last = 1 + rnd(16);
      d[M.P.last] = last; d[M.P.scale] = scale; d[M.P.flags] = [0, 0x40, 1][round % 3];
      for (let k = 0; k < 16; k++) for (const part of [0, 1]) for (let i = 0; i < 10; i++) { if (i === 5 && M.isOn(d, 'hits', part, k, 4)) continue; if (!rnd(4)) M.setOn(d, 'hits', part, k, i, true); if (!rnd(4)) M.setOn(d, 'accents', part, k, i, true); }
      for (let k = 0; k < 16; k++) for (const w of M.S.notes) if (!rnd(3)) d[k * REC + H(w)] = 0x80 | rnd(128);
      banks[0].set(d, M.PATTERN_AREA);
      const chan = (c) => (unit === 888 && c < 2 ? 'track 1 or 2' : `ch${c}`); // see the next test
      const s = M.initSettings(); s[H(1)] = 0x80; banks[0].set(s, M.SETTINGS); // TxTrg: it says what it plays
      const x = start(unit, banks), p = G.patternModel(d), tick = 60000 / 120 / 48;
      x.played = []; const t0 = x.ms; x.key(0x82, 0x10); x.run(p.length * tick + 8);
      const on = x.played.filter((e) => e.vel), t1 = on.length ? t0 + 11 : 0, at = (e) => Math.round((e.ms - t1) / tick / T);
      const got = on.map((e) => (e.track ? `${at(e)} ${chan(e.status & 15)} ${e.note} ${e.vel > 64 ? 'loud' : ''}` : `${at(e)} drum ${e.drum === 53 ? 52 : e.drum}`)).filter((t) => Number(t.split(' ')[0]) < p.length / T);
      const n = p.length / T / last, want = p.events.flatMap((e) => (e.part === 'D' ? [`${e.tick / T} drum ${e.note}`] : Array.from({ length: n }, (_, r) => `${e.tick / T + r * last} ${chan(Number(e.part[1]) - 1)} ${e.note} ${e.vel > 64 ? 'loud' : ''}`)));
      eq(got.sort(), want.sort(), `round ${round}, scale ${scale}, ${last} steps, flags ${d[M.P.flags]}`);
    }
  });

  test(`${N}: in PATT mode Midi Track 3's note is the HiHat's Source too`, { skip }, () => {
    const source = (v) => { const bank = M.initBank(unit), d = M.initPattern(unit); for (let k = 0; k < 16; k++) { M.setOn(d, 'hits', 0, k, 4, true); d[k * REC + H(0x12)] = v; } bank.set(d, M.PATTERN_AREA); const x = start(unit, [bank, ...[1, 2, 3].map((n) => M.initBank(unit, n))]); x.key(0x82, 0x1c); x.key(0x82, 0x10); x.run(400); return x.reg(0, 0x95) & 0x18; }; // 95: where the kit's Source is kept
    for (const v of [0, 0x88, 0x98]) assert.equal(source(v), v & 0x18);
  });

  test(`${N}: the Midi Tracks' channels${unit === 888 ? ': 1 and 2 lose theirs when a kit is loaded, until the pattern changes' : ''}`, { skip }, () => {
    const bank = M.initBank(unit), d = M.initPattern(unit);
    M.P.tracks.forEach((at, t) => { d[at] = 5 + t; }); for (let k = 0; k < 16; k++) for (const w of M.S.notes) d[k * REC + H(w)] = 0x80 | 24;
    bank.set(d, M.PATTERN_AREA); bank.set(d, M.PATTERN_AREA + M.PATTERN);
    const x = start(unit, [bank, ...[1, 2, 3].map((n) => M.initBank(unit, n))]), channels = () => { x.played = []; x.run(600); return [...new Set(x.played.filter((e) => e.track && e.vel).map((e) => e.status & 15))].sort(); };
    x.key(0x82, 0x10); eq(channels(), unit === 888 ? [0, 7, 8] : [5, 6, 7, 8]);
    x.midi(M.selectPattern(1).flat()); x.run(2500); eq(channels(), [5, 6, 7, 8]);
  });
}
