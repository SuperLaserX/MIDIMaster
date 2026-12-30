// The editor of the first Alpha Base against that unit's own OS (AlphaBas.bin), run in an emulator (tools/jomox/alphabase.mjs):
// messages go in through its MIDI receiver, texts come from its display routine, controllers and dumps from its senders.
// Skipped where the OS file or the emulator is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/jomox-alphabase.js';
import mk2 from '../js/devices/defs/jomox-alphabase-mk2.js';
import { M, X } from '../js/devices/defs/jomox-alphabase-layout.js';
import * as G from '../js/devices/defs/jomox-alphabase-mk2-groove.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const emu = await import('../tools/jomox/alphabase.mjs').catch(() => null);
const skip = !emu?.haveImage(emu.IMAGE1);
const KIT = 0x208f, PAT = 0x7e6; // where this OS has the kit and the pattern
let seed = 7; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const wordsAt = (u, a, n) => { const d = new Uint8Array(n * 2); for (let i = 0; i < n; i++) M.setWord(d, i, u.cpu.near[a + i]); return d; };
const kitIn = (u) => wordsAt(u, KIT, M.KIT_WORDS), patternIn = (u) => wordsAt(u, PAT, M.PATTERN_WORDS);
const farWords = (u, a, n) => { const d = new Uint8Array(n * 2); for (let i = 0; i < n; i++) M.setWord(d, i, u.cpu.rd((a + i) >>> 16, (a + i) & 0xffff)); return d; };
const differ = (a, b, base) => { const o = []; for (let i = 0; i < a.length / 2; i++) if (M.word(a, i) !== M.word(b, i)) o.push(`${(base + i).toString(16)}: ${M.word(a, i).toString(16)} / ${M.word(b, i).toString(16)}`); return o; };
const P = new Map(X.KIT_PARAMS.map((p) => [p.key, p]));
/** Any kit the pages can make. */
function anyKit() { const d = M.initKit(); for (const p of X.KIT_PARAMS) { const [lo, hi] = p.options ? [0, p.options.length - 1] : [p.min, p.max], v = lo + rnd(hi - lo + 1); writeParam(d, p, p.options ? p.options[v][0] : v); } return M.setName(d, `Any ${rnd(1000)}`); }
const give = (u, list) => (list ?? []).forEach((m) => u.midi([...m]));
/** The text the display must show for a setting of kit d. */
function textOf(s, d) {
  const p = P.get(s.key), v = readParam(d, p);
  if (s.text) return s.text[v];
  if (p.options) return p.options.find(([o]) => o === v)[1].split(' ')[0];
  const t = formatParam(p, v); return /^S/.test(t) ? t : String(Math.floor(Number(t))).padStart(3, '0');
}

test('the unit takes a kit and a pattern and sends the same back', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 });
  for (let i = 0; i < 4; i++) {
    const d = anyKit(); u.midi([...M.kitDump(d)]);
    assert.deepEqual(differ(kitIn(u), d, KIT), []);
    assert.deepEqual(Uint8Array.from(u.dump(0)), M.kitDump(d));
    const p = M.initPattern(); for (let k = 0; k < p.length; k++) p[k] = rnd(256);
    u.midi([...M.patternDump(p)]);
    assert.deepEqual(differ(patternIn(u), p, PAT), []);
    assert.deepEqual(Uint8Array.from(u.dump(2)), M.patternDump(p));
  }
  // the third byte the manual prints is not taken
  const was = kitIn(u), wrong = M.kitDump(M.initKit()); wrong[2] = 0x7e; u.midi([...wrong]);
  assert.deepEqual(kitIn(u), was);
  // "all" kits are sixteen, from the flash and not from the memory a kit is stored to by MIDI
  const far = (a, i, x) => u.cpu.wr((a + i) >>> 16, (a + i) & 0xffff, x);
  for (let n = 0; n < 128; n++) for (let i = 0; i < M.KIT_WORDS; i++) { far(0x11fd0000, n * M.KIT_WORDS + i, n * 256 + i); far(0x40000000, n * M.KIT_WORDS + i, 0xffff); }
  const b = u.dump(1), len = M.lengthOf(1); assert.equal(b.length, 16 * len);
  for (let n = 0; n < 16; n++) { const raw = Uint8Array.from(b.slice(n * len, n * len + len)); assert.ok(M.isDump(raw, 1)); assert.equal(M.word(M.dataOf(raw), 100), n * 256 + 100); }
  // "all" patterns is broken in this OS (a word missing on the stack at 1a17h): it stops after three. The editor does not use it
  assert.equal(u.dump(3).length, 3 * M.lengthOf(2));
});

/** Where this unit shows a setting: two lines, so that the Mk II's lower line (page[1]) is a page of its own. */
const placeOf = ({ section, page: [page, line, field] }) => [page + line * (/^x[12]$/.test(section) ? 6 : 2), field];
test('every setting of a kit stands where the display shows it, with its text', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }); let seen = 0;
  for (let round = 0; round < 24; round++) {
    const d = anyKit();
    if (round < 2) for (const p of X.KIT_PARAMS) writeParam(d, p, p.options ? p.options[round ? p.options.length - 1 : 0][0] : round ? p.max : p.min);
    u.midi([...M.kitDump(d)]);
    const pages = new Map();
    for (const s of X.KIT_SPECS.filter((x) => x.page)) {
      const [page, field] = placeOf(s);
      if (!pages.has(page)) pages.set(page, u.page(page));
      const [names, values] = pages.get(page);
      assert.equal(names.slice(2 + field * 6, 8 + field * 6).replace('#', '').trim().split(' ')[0], s.shown, `${s.key}: the name on page ${page}`);
      let want = textOf(s, d);
      if (want === 'S00') want = '000';
      assert.equal(values.slice(1 + field * 6, 7 + field * 6).trim().replace('#', ''), want, `${s.key} = ${readParam(d, P.get(s.key))}`);
      seen++;
    }
  }
  assert.equal(seen, 24 * X.KIT_SPECS.filter((x) => x.page).length);
  assert.deepEqual(X.KIT_SPECS.filter((x) => !x.page).map((x) => x.key), ['x1.mono', ...[1, 2, 3, 4, 5, 6].map((i) => `fm.chord${i}`)]);
  // no page has a Noise Volume
  for (let page = 0; page < 104; page++) assert.ok(!/NzVol/.test(u.page(page)[0]), `page ${page}`);
});

test('a change on the page reaches the unit exactly, by controller or as a kit', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), d = anyKit(), count = { cc: 0, kit: 0 };
  u.midi([...M.kitDump(d)]);
  for (const p of X.KIT_PARAMS) {
    const all = p.options ? p.options.map(([v]) => v) : [p.min, p.min + 1, (p.min + p.max) >> 1, p.max - 1, p.max, p.min + rnd(p.max - p.min + 1)];
    for (const v of all.length > 12 ? [all[0], all[1], all[rnd(all.length)], all[rnd(all.length)], all.at(-1)] : all) {
      writeParam(d, p, v);
      if (readParam(d, p) !== v) assert.fail(`${p.key} ${v}`);
      const out = p.send(v, {}, d);
      // the operators' envelope times take the emulator seconds each by controller; what they store is checked below
      if (out[0][0] !== 0xf0 && out[0][0] === 0xba && out[0][1] > 13 && out[0][1] < 30) { u.midi([...M.kitDump(d)]); continue; }
      count[out[0][0] === 0xf0 ? 'kit' : 'cc']++;
      give(u, out);
      assert.deepEqual(differ(kitIn(u), d, KIT), [], `${p.key} = ${v} by ${out[0][0] === 0xf0 ? 'kit' : [...out[0]]}`);
    }
  }
  assert.ok(count.cc > 700 && count.kit > 100, JSON.stringify(count));
});

test('the controllers do in the editor\'s table what they do in the OS', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), n = u.cpu.near;
  for (const ch of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15]) for (let cc = 0; cc < 128; cc++) {
    if (cc === 63 || (ch === 15 && cc === 62)) continue; // choose and store a kit
    const slow = ch === 10 && cc > 13 && cc < 30;
    for (const v of slow ? [1] : [0, 1, 3, 65, 127]) for (const fill of slow ? [0] : [0, 0x2a]) {
      const d = new Uint8Array(M.KIT).fill(fill);
      for (let i = 0; i < M.KIT_WORDS; i++) n[KIT + i] = M.word(d, i);
      u.midi([0xb0 | ch, cc, v]);
      X.applyController(d, ch, cc, v);
      assert.deepEqual(differ(kitIn(u), d, KIT), [], `channel ${ch + 1}, controller ${cc} = ${v}`);
    }
  }
});

test('a knob turned on the unit arrives as the display then shows it', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), n = u.cpu.near; n[0xe1] = 500; // the samples it holds
  let taken = 0;
  for (let ins = 0; ins < 11; ins++) for (const b of [0, 1]) for (let knob = 0; knob < 16; knob++) {
    const page = ins * 8 + (knob >> 2) * 2 + b, spec = X.KIT_SPECS.find((s) => { if (!s.page || s.section !== M.INSTRUMENTS[ins].key) return false; const [p, f] = placeOf(s); return p === page && f === (knob & 3); });
    if (!spec || !spec.cc || (ins === 10 && spec.shown === 'F3-4')) continue; // sent as 0 by the unit
    const d = M.initKit(); writeParam(d, P.get(spec.key), P.get(spec.key).options ? P.get(spec.key).options[0][0] : 0); u.midi([...M.kitDump(d)]);
    let sent = []; for (let i = 0; i < 6; i++) sent = u.knob(ins, knob, b, 9);
    const m = sent.at(-1), real = kitIn(u);
    assert.ok(m, spec.key);
    X.takeFromUnit(d, m[0] & 15, m[1], m[2]);
    const p = P.get(spec.key), got = readParam(d, p), want = readParam(real, p), step = p.max === 511 ? 8 : p.max === 255 ? 2 : 1;
    assert.equal(Math.floor(got / step), Math.floor(want / step), `${spec.key} from ${m}`);
    taken++;
  }
  assert.ok(taken > 200, String(taken));
});

test('choosing and storing kits, choosing patterns', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), kit = def.objects.find((o) => o.key === 'kit'), kitbank = def.objects.find((o) => o.key === 'kitbank'), ctx = { loaded: new Set() };
  const RAM = 0x40000000, a = anyKit(), b = anyKit();
  give(u, kit.slots.store(2, 5, ctx, a)); give(u, kit.slots.store(7, 15, ctx, b));
  assert.deepEqual(differ(farWords(u, RAM + 37 * M.KIT_WORDS, M.KIT_WORDS), a, KIT), []);
  assert.deepEqual(differ(farWords(u, RAM + 127 * M.KIT_WORDS, M.KIT_WORDS), b, KIT), []);
  give(u, kit.slots.recall(2, 5, ctx)); assert.deepEqual(differ(kitIn(u), a, KIT), []);
  give(u, kitbank.slots.store(0, 1, ctx, kitbank.init())); assert.deepEqual(differ(farWords(u, RAM + 31 * M.KIT_WORDS, M.KIT_WORDS), M.initKit(), KIT), []);
  assert.deepEqual(differ(farWords(u, RAM + 37 * M.KIT_WORDS, M.KIT_WORDS), a, KIT), [], 'the other kits stay');
  // a pattern: a program change on channel 14 brings it from the memory; there is nothing more to it than the message carries
  const pattern = def.objects.find((o) => o.key === 'pattern'), n = 2 * 16 + 9;
  for (let i = 0; i < M.PATTERN_WORDS; i++) { const x = 0x40010000 + n * M.PATTERN_WORDS + i; u.cpu.wr(x >>> 16, x & 0xffff, i); }
  give(u, pattern.slots.recall(2, 9, ctx));
  assert.notEqual(u.cpu.near[PAT + 77], 77, 'stopped, the bank stays the one the Bank key chose');
  u.cpu.near[0xd77] = u.cpu.near[0x7db] = 2; // what the Bank key does
  give(u, pattern.slots.recall(2, 9, ctx));
  for (let i = 0; i < M.PATTERN_WORDS; i++) assert.equal(u.cpu.near[PAT + i], i);
  const p = M.initPattern(); give(u, [M.patternDump(p)]);
  assert.deepEqual(differ(patternIn(u), p, PAT), []);
});

test('mutes', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), parts = def.objects.find((o) => o.key === 'parts'), was = [];
  for (let i = 0; i < 11; i++) {
    const p = parts.params.find((x) => x.key === `${M.INSTRUMENTS[i].key}.mute`), at = 0x6bf - i;
    give(u, p.send(1)); was.push(u.cpu.near[at]); give(u, p.send(0)); was.push(u.cpu.near[at]);
  }
  assert.deepEqual(was, Array.from({ length: 22 }, (_, i) => 1 - i % 2));
});

test('the steps of a pattern as the unit\'s own step editing makes them', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), d = M.initPattern(), set = (key, v) => writeParam(d, X.PATTERN_PARAMS.find((p) => p.key === key), v);
  u.midi([...M.patternDump(d)]);
  for (let i = 0; i < 40; i++) {
    const k = rnd(64), t = rnd(11), key = M.INSTRUMENTS[t].key, cc = X.LOCKS[t][rnd(X.LOCKS[t].length)], v = rnd(128);
    u.call(0x10c6, k, 1, t); set(`${key}.on${k + 1}`, 1);
    if (i & 1) { u.call(0x1100, k, 1, t); set(`${key}.acc${k + 1}`, 1); }
    if (i & 2) { u.call(0x113a, k, 1, t); set(`${key}.roll${k + 1}`, 1); }
    assert.equal(u.call(0x10ec, k, t), 1); assert.equal(u.call(0x1125, k, t), i & 1 || (M.hit(d, k, t).accent ? 1 : 0));
    if (!(M.word(d, M.stepAt(k, t) + 1) & M.LOCKED)) { u.cpu.near[0x7bc] = 1 << (k & 15); u.cpu.near[0x1d] = k >> 4; u.cpu.near[0xd88] = 1; u.call(0x134d, t, cc.cc, v); // the step held, a knob turned
      set(`${key}.lock${k + 1}`, X.LOCKS[t].indexOf(cc) + 1); set(`${key}.lockv${k + 1}`, v); }
  }
  assert.deepEqual(differ(patternIn(u), d, PAT), []);
  M.SCALES.forEach(({ ticks }, i) => { u.cpu.near[0xd72] = i; u.call(0x4c15, 0); assert.equal(u.cpu.near[0x7dc], ticks); });
  const at = 0xbf03; assert.deepEqual(X.ROLL_HITS, Array.from(u.image.slice(at, at + 60)));
  // the groove page's pattern, with its accents
  const model = G.patternModel(M.initPattern()); model.events = [{ part: 'D', tick: 24, note: G.noteOf(1), vel: 127, gate: 6 }, { part: 'D', tick: 36, note: G.noteOf(10), vel: 60, gate: 6 }];
  u.midi([...M.patternDump(G.patternBytes(model, M.initPattern()).d)]);
  assert.deepEqual([u.call(0x10ec, 2, 1), u.call(0x1125, 2, 1), u.call(0x10ec, 3, 10), u.call(0x1125, 3, 10), u.call(0x10ec, 2, 2)], [1, 1, 1, 0, 0]);
});

test('kits and patterns of the Mk II, translated, are what this unit shows and plays', { skip }, () => {
  const u = new emu.AlphaBase({ map: emu.MK1 }), get = (def2, key) => def2.objects.find((o) => o.key === key), d = get(mk2, 'kit').init();
  const W = new Map(get(mk2, 'kit').params.map((p) => [p.key, p]));
  for (const [k, v] of Object.entries({ 'ch.hpcut': 77, 'ch.nzvol': 20, 'ch.metal': 5, 'ch.rout': 1, 'cp.env': 33, 'cp.nzvol': 90, 'rd.env': 99 })) writeParam(d, W.get(k), v);
  const { data } = get(def, 'kit').fromCommon(get(mk2, 'kit').toCommon(d), null);
  give(u, get(def, 'kit').toSyx(data));
  const shown = (key) => { const s = X.KIT_SPECS.find((x) => x.key === key), [page, f] = placeOf(s); return u.page(page)[1].slice(1 + f * 6, 7 + f * 6).trim().replace('#', ''); };
  assert.deepEqual(['ch.hpcut', 'cp.env', 'rd.env'].map(shown), ['077', '033', '099']);
});
