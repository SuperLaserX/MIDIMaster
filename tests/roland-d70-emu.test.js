// The D-70 editor against the unit's own operating system (1.12, 1.14, 1.16, 1.19) run in tools/roland/la/d70.mjs: every address
// with the range and the display text the OS gives it, and reading, sending, storing, playing and a whole dump through the
// app's own queue in real time. Skipped without the images in re/roland/d70.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBankNames } from '../js/devices/generic/objects.js';
import { fullDumpSteps, runFullDump } from '../js/devices/generic/fulldump.js';
import { VERSIONS, skip, unit, osMap, peek, internal, onCard, played, screen, popup, formatCard, obj, byKey, random, same, sysexOf, feed, app, U, d70 } from './helpers/roland-d70-unit.js';

const [P, T, N, R, S, Y] = ['performance', 'patch', 'tone', 'rhythm', 'userset', 'system'].map(obj);
const demo = () => d70.simulate().state;
const part = (mem, from, n) => mem.slice(from, from + n);
const clear = (u) => { assert.equal(popup(u), null, screen(u)); assert.ok(!/Buffer|Error/.test(screen(u)), screen(u)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until the unit has worked through what it was sent (it takes a message in bit by bit): `d` at address `addr`. */
async function landed(u, addr, d, msg) { for (let i = 0; i < 200 && peek(u, addr, d.length).some((x, k) => x !== d[k]); i++) await sleep(20); same(peek(u, addr, d.length), d, msg); }

// ------------------------------------------------------------------ the map and the texts
// The areas of the OS's table in its order: setup, channel names, what is played, the internal memory, the RAM card.
const AREAS = [['system', 0, 1, 0], ['system', 8, 1, 8], ['userset', U.LIVE.userset, 1], ['performance', U.LIVE.performance, 1], ['patch', U.LIVE.patch, 5], ['tone', U.LIVE.tone, 20],
  ...[0, U.CARD].flatMap((c) => [['rhythm', U.MEMORY.rhythm + c, 1], ['userset', U.MEMORY.userset + c, 10], ['performance', U.MEMORY.performance + c, 64], ['patch', U.MEMORY.patch + c, 16], ['patch', U.MEMORY.patch + c + 16 * U.SIZE.patch, 112], ['tone', U.MEMORY.tone + c, 128]])];
// The editor writes a few of the display's short forms out.
const LONG = { Sostnuto: 'Sostenuto', 'Perform up': 'Performance up', 'Perform down': 'Performance down', 'Cont Map': 'Control map', Norm: 'Normal', SW: 'Switch', Bypss: 'Bypass', Sus: 'Sustain', 'No Sus': 'No sustain' };
const FORMATTER = [4, 0x9c34]; // the OS's routine that writes a value of format r27 on the display, the same place in the four versions
/** The text the OS writes for value v of display format f, as the editor's lists spell it. */
function osTexts(m) {
  const seen = new Map();
  return (f, v) => {
    const k = f * 128 + v;
    if (!seen.has(k)) {
      for (let i = 0; i < 40; i++) m.vram[m.lcd.text + 7 * 40 + i] = 0x20;
      m.call(...FORMATTER, { 0x1c: v, 0x25: 0xff, 0x24: 0, 0x27: f, 0x96: 0, 0x97: 7, 0x26: 127 }, { restore: true, limit: 3e6 });
      let t = m.lines()[7].replace(/\{b2\}/, ' up').replace(/\{bd\}/, ' down').replace(/\{f[0-7]\}/g, '').replace(/\s+/g, ' ').trim();
      if (f === 14 || f === 38 || f === 53) t = t.replace(' ', ''); // keys: "C -1"
      if (f === 40) t = `${t.replace('(', ' (')} Hz)`; // master tune: "+0(440.0"
      if (f === 52) t = t.replace('(', ' (');
      if (f === 43) t = t.replace(/^([UDI]) ?(\d+)$/, '$1-$2');
      if (f === 23) { const c = /^C\.Chg ?(\d+)\/(.*)$/.exec(t); if (c) t = `CC ${c[1]}${/^-+$/.test(c[2]) ? '' : ` ${c[2]}`}`; }
      seen.set(k, LONG[t] ?? t);
    }
    return seen.get(k);
  };
}
for (const v of VERSIONS) {
  test(`OS ${v}: every address has the setting, the range and the display text the OS gives it`, skip, async (t) => {
    const M = await osMap(v), m = await unit(v), text = osTexts(m); let addresses = 0, texts = 0;
    assert.equal(M.areas.length, AREAS.length); assert.equal(M.special[0].start, U.END, 'the settings end where the display text begins');
    M.areas.forEach((a, i) => {
      const [key, start, count, base = 0] = AREAS[i], by = new Map(obj(key).params.map((p) => [p.offset, p])), { min, max } = U.limits(key);
      assert.deepEqual([a.start, a.count], [start, count], `area ${i}`); if (i > 1) assert.equal(a.size, U.SIZE[key], key); else assert.equal(a.size, i ? 160 : 8);
      for (const q of a.params) {
        const off = q.off + base, p = by.get(off), where = `${key} ${off}`; addresses++;
        if (q.text) { assert.ok(!p && min[off] === 32 && max[off] === 127, `${where}: a character`); continue; }
        if (q.none || q.max === 0) { assert.ok(!p && U.UNUSED[key].includes(off), `${where}: nothing`); continue; }
        assert.ok(p, `${where}: a setting`);
        assert.equal(p.max + (p.bias ?? 0), q.max, `${where} ${p.key}: largest value`);
        const f = q.signedMin, drawn = p.key.endsWith('bendDown'); // its page writes Bend Down itself (-48 to 0)
        if (!drawn) assert.equal(p.fmt, f, `${where} ${p.key}: display format`);
        if (i > 6 || f >= 54 || drawn || (p.dynamic && !p.options)) continue; // numbers of performances, patches, tones and original tones: by name, below
        for (let x = 0; x <= q.max; x++) { const mine = U.textOf(p, x), os = text(f, x); texts++; if (mine !== os && !(f === 43 && mine.startsWith(`${os} `))) assert.equal(mine, os, `${where} ${p.key} = ${x}`); }
      }
    });
    t.diagnostic(`${addresses} addresses, ${texts} value texts`);
  });
}

// ------------------------------------------------------------------ through the app
for (const v of VERSIONS) {
  test(`OS ${v} through the app: finds the Unit Number, reads what is played, then sends every object whole`, skip, async () => {
    const sim = demo(), u = await unit(v, { dev: 20, fill: sim.mem }), x = app(u), ctx = () => x.g.ctx;
    try {
      // what a connection reads
      same(await x.fetch('system'), peek(u, 0, U.SIZE.system)); assert.equal(x.g.deviceId, 20); assert.match(String(x.said[0]), /Unit Number 21/);
      same(await x.fetch('performance'), played(u).slice(5, 5 + U.SIZE.performance)); assert.equal(U.getName(x.g.objectData.performance), 'Demo 2');
      T.target.set('2'); same(await x.fetch('patch'), peek(u, U.liveAddr('patch', 2), U.SIZE.patch)); assert.equal(U.getName(x.g.objectData.patch), 'Demo I8');
      N.target.set('9'); same(await x.fetch('tone'), peek(u, U.liveAddr('tone', 9), U.SIZE.tone)); assert.equal(U.getName(x.g.objectData.tone), U.ORIGINALS[7 + 1]);
      same(await x.fetch('rhythm'), part(sim.mem, U.MEMORY.rhythm, U.SIZE.rhythm)); same(await x.fetch('userset'), [0, 1, 2, 3, 4]);
      const first = x.t.sent.length;
      // right behind those reads: every object whole, and each lands
      const before = internal(u), sent = [[P, 0], [T, 3], [N, 14], [S, 0]].map(([o, n]) => { o.target?.set(String(n)); const d = random(o.key, `New ${o.key}`); x.send(o.sendAll.build(d, ctx())); return [o, n, d]; });
      const setup = random('system'); x.send(Y.sendAll.build(setup, ctx())); setup[2] = 20; setup[3] = 1; await x.settle(0);
      for (const [o, n, d] of sent) await landed(u, U.liveAddr(o.key, n), d, `${o.label} sent whole`);
      await landed(u, 0, setup, 'the setup, but for Unit Number and Exclusive Rx'); clear(u);
      same(internal(u), before, 'nothing of it went into the memory');
      const r = random('rhythm'), t0 = performance.now(); x.send(R.sendAll.build(r, ctx())); await x.settle(0); await landed(u, U.MEMORY.rhythm, r, 'the rhythm setup'); clear(u);
      assert.ok(performance.now() - t0 < 12000, `rhythm setup in ${Math.round(performance.now() - t0)} ms`);
      before.set(r, 0); same(internal(u), before, 'only the rhythm setup changed in the memory');
      // and single settings right behind a whole object
      const d = random('performance', 'Again'); x.send(P.sendAll.build(d, ctx()));
      for (const k of ['p4_level', 'rvType', 'z3_ch', 'r_ch']) { const p = byKey('performance', k); d[p.offset] = p.max + (p.bias ?? 0); x.send(P.sendParam(p, 0, d, ctx())); }
      await x.settle(0); await landed(u, U.liveAddr('performance'), d, 'single settings behind a whole performance'); clear(u);
      // what a user does next: a stored performance by its number. Its reads end right before 1916 values in messages of 256,
      // and the unit sets up its tones again when a read ends, now that tones came by messages
      sim.choose(0, 30); await P.slots.play(x.api, 0, 30); await x.settle(0); await landed(u, U.liveAddr('performance'), sim.mem.slice(U.liveAddr('performance'), U.MEMORY.rhythm), 'a stored performance right behind its reads'); clear(u);
      T.target.set('1'); await T.slots.play(x.api, 0, 77); await x.settle(0); await landed(u, U.liveAddr('patch', 1), sim.get('patch', 0, 77), 'a stored patch right behind its reads'); await landed(u, U.liveAddr('tone', 7), sim.get('tone', 0, 80), 'and its last tone'); clear(u);
      for (const m of x.t.sent.slice(first)) assert.equal(m[2], 20, 'every message with the Unit Number found');
    } finally { x.stop(); T.target.set('0'); N.target.set('0'); }
  });
}

test('OS 1.19 through the app: names, stores read back, Memory Protect', skip, async () => {
  const sim = demo(), u = await unit('1.19', { fill: sim.mem }), x = app(u), ctx = () => x.g.ctx;
  try {
    await x.fetch('system'); const t0 = performance.now();
    await readBankNames(x.g, P, 0); const took = performance.now() - t0; assert.ok(took < 15000, `64 names in ${Math.round(took)} ms`);
    assert.deepEqual([...x.g.slotNames.performance.values()], Array.from({ length: 64 }, (_, i) => `Demo ${i + 1}`));
    assert.equal(await T.slots.fetchName(x.api, 0, 127), 'Demo I128'); assert.equal(await N.slots.fetchName(x.api, 0, 46), U.ORIGINALS[46]);
    // a store changes that place alone and is read back; patches 16 and 17 lie in two parts of the unit's memory
    for (const [o, i] of [[P, 63], [T, 15], [T, 16], [T, 127], [N, 0], [N, 127], [S, 9]]) {
      const before = internal(u), d = random(o.key, `Kept ${i + 1}`); x.send(o.slots.store(0, i, ctx(), d)); assert.equal(await o.slots.stored(x.api, 0, i, d), true, `${o.key} ${i + 1}`);
      before.set(d, U.placeAddr(o.key, 0, i) - U.MEMORY.rhythm); same(internal(u), before, `only ${o.key} ${i + 1} changed`); same(await o.slots.fetch(x.api, 0, i), d); clear(u);
    }
    // Memory Protect on: the unit shows a message, keeps what it has and answers nothing until EXIT; then it works again
    u.protect = true; const before = internal(u), d = random('tone', 'Not kept'); x.send(N.slots.store(0, 3, ctx(), d));
    await assert.rejects(N.slots.stored(x.api, 0, 3, d), /Press EXIT/); assert.equal(popup(u), 'Internal Memory Protect On!'); same(internal(u), before);
    u.press('EXIT'); await sleep(1500); clear(u); assert.equal(U.getName(await N.slots.fetch(x.api, 0, 3)), U.ORIGINALS[3]);
    // the Rhythm setup and Setup pages write the memory too; what is played does not
    const r = (await x.fetch('rhythm')).slice(), k = byKey('rhythm', 'k10_level'); r[k.offset] = 55; x.send(R.sendParam(k, 55, r, ctx())); await x.settle(300); assert.equal(popup(u), 'Internal Memory Protect On!'); u.press('EXIT'); await sleep(300);
    const s = (await x.fetch('system')).slice(), tune = byKey('system', 'tune'); s[0] = 100; x.send(Y.sendParam(tune, 36, s, ctx())); await x.settle(300); assert.equal(popup(u), 'Internal Memory Protect On!'); u.press('EXIT'); await sleep(300);
    same(internal(u), before); assert.equal(peek(u, 0, 1)[0], 64);
    const e = random('performance', 'Played'); x.send(P.sendAll.build(e, ctx())); await x.settle(0); await landed(u, U.liveAddr('performance'), e, 'what is played takes it with Memory Protect on'); clear(u);
  } finally { x.stop(); }
});

test('OS 1.19 through the app: a stored performance plays as chosen on the panel; a new number brings its sound', skip, async () => {
  const sim = demo(), a = await unit('1.19', { fill: sim.mem }), b = await unit('1.19', { fill: sim.mem }), x = app(a), ctx = () => x.g.ctx;
  try {
    // at power on the unit itself loads a performance with the patches and tones behind its numbers
    const first = Number(/\d+/.exec(U.getName(played(a).slice(5)))[0]) - 1, its = [0, 1, 2, 3, 4].map((k) => (first * 5 + k) % 128);
    same(played(a).slice(5), [...sim.get('performance', 0, first), ...its.flatMap((n) => [...sim.get('patch', 0, n)]), ...its.flatMap((n) => [0, 1, 2, 3].flatMap((k) => [...sim.get('tone', 0, (n + k) % 128)]))], 'at power on');
    b.press('PERFORMANCE'); b.press('BANK3'); b.press('NUMBER5'); b.ms(600); assert.equal(U.getName(peek(b, U.liveAddr('performance'), 10)), 'Demo 21');
    await x.fetch('system'); await P.slots.play(x.api, 0, 20); await x.settle(0); await landed(a, U.liveAddr('performance'), played(b).slice(5), 'performance I-35 with its patches and tones, as the panel loads them'); clear(a);
    same(x.g.objectData.performance, sim.get('performance', 0, 20)); assert.equal(d70._test.stateOf(ctx()).bank, 0);
    // the patch of part 1, one further: the panel's Part page and the editor's list
    b.press('PART'); b.ms(300); b.press('RIGHT'); b.press('INC'); b.ms(700); assert.equal(U.getName(peek(b, U.liveAddr('patch', 0), 10)), 'Demo I102');
    const p = byKey('performance', 'p0_patch'), d = x.g.objectData.performance.slice(); d[p.offset] = 101; x.send(P.sendParam(p, 101, d, ctx())); await d70._test.stateOf(ctx()).busy; await x.settle(0);
    await landed(a, U.liveAddr('performance'), played(b).slice(5), 'the patch and its four tones came with the number'); clear(a); assert.deepEqual(x.said.slice(1), []);
    // a tone of that patch by its number
    T.target.set('0'); const q = byKey('patch', 't2_tone'), e = (await x.fetch('patch')).slice(); assert.equal(U.getName(e), 'Demo I102'); e[q.offset] = 90; x.send(T.sendParam(q, 90, e, ctx())); await d70._test.stateOf(ctx()).busy; await x.settle(0);
    await landed(a, U.liveAddr('tone', 2), sim.get('tone', 0, 90), 'the tone came with its number'); assert.equal(peek(a, U.liveAddr('patch', 0) + q.offset, 1)[0], 90); clear(a);
    // a patch and a tone from the memory onto a part
    T.target.set('3'); await T.slots.play(x.api, 0, 60); await x.settle(0); await landed(a, U.liveAddr('patch', 3), sim.get('patch', 0, 60), 'a stored patch on part 4');
    for (let k = 0; k < 4; k++) await landed(a, U.liveAddr('tone', 12 + k), sim.get('tone', 0, 60 + k), `its tone ${k + 1}`);
    N.target.set('17'); await N.slots.play(x.api, 0, 100); await x.settle(0); await landed(a, U.liveAddr('tone', 17), sim.get('tone', 0, 100), 'a tone on its place'); clear(a);
    // the unit's own bulk dump of what is played (EDIT, F5 System, F4 T>M, F1, ENTER): every message answered, the result read as objects
    await x.settle(1000); // a unit that still works on the last message misses a short press
    const got = []; x.t.on('sysex', (raw) => got.push(raw)); a.press('EDIT'); a.press('F5'); a.press('F4'); a.press('F1'); a.press('ENTER'); for (let i = 0; i < 300 && got.at(-1)?.[4] !== 0x45; i++) await sleep(20);
    await sleep(300); assert.deepEqual(got.map((raw) => raw[4]), [0x40, ...Array(8).fill(0x42), 0x45]); clear(a);
    const items = d70.libraryItems(got.filter((raw) => raw[4] === 0x42)), now = played(a); assert.deepEqual(items.map((y) => y.object), ['userset', 'performance', ...Array(5).fill('patch'), ...Array(20).fill('tone')]);
    same(items.flatMap((y) => [...y.data]), now, 'the dump holds what is played'); assert.equal(items[2].label, 'Patch of part 1'); assert.equal(items[26].label, 'Tone U-4 of part 5');
  } finally { x.stop(); T.target.set('0'); N.target.set('0'); }
});

test('OS 1.19 through the app: the RAM card, formatted by the unit', skip, async () => {
  const sim = demo(), a = await unit('1.19', { card: true, fill: sim.mem }), b = await unit('1.19', { card: true, fill: sim.mem }), x = app(a), ctx = () => x.g.ctx;
  try {
    await x.fetch('system'); same(onCard(a), part(sim.mem, U.MEMORY.rhythm + U.CARD, U.CARD), 'the card as filled');
    assert.equal(await P.slots.fetchName(x.api, 1, 4), 'Demo 69'); same(await R.slots.fetch(x.api, 1, 0), sim.get('rhythm', 1, 0)); same(await S.slots.fetch(x.api, 1, 9), sim.get('userset', 1, 9));
    // a performance of the card takes its patches and tones from the card
    b.press('PERFORMANCE'); b.press('INT/CARD'); b.press('BANK1'); b.press('NUMBER5'); b.ms(600); assert.equal(U.getName(peek(b, U.liveAddr('performance'), 10)), 'Demo 69'); assert.equal(U.getName(peek(b, U.liveAddr('patch', 0), 10)), 'Demo C21');
    await P.slots.play(x.api, 1, 4); await x.settle(0); await landed(a, U.liveAddr('performance'), played(b).slice(5), 'card performance C-15 as the panel loads it'); clear(a); assert.equal(d70._test.stateOf(ctx()).bank, 1);
    b.press('PART'); b.ms(300); b.press('RIGHT'); b.press('INC'); b.ms(700); assert.equal(U.getName(peek(b, U.liveAddr('patch', 0), 10)), 'Demo C22');
    const p = byKey('performance', 'p0_patch'), d = x.g.objectData.performance.slice(); d[p.offset] = 21; x.send(P.sendParam(p, 21, d, ctx())); await d70._test.stateOf(ctx()).busy; await x.settle(0);
    await landed(a, U.liveAddr('performance'), played(b).slice(5), 'the new patch came from the card'); clear(a);
    // stores on the card, read back; the internal memory stays
    const inside = internal(a);
    for (const [o, i] of [[P, 0], [T, 16], [N, 127], [S, 0], [R, 0]]) {
      const before = onCard(a), e = random(o.key, `Card ${i + 1}`); x.send(o.slots.store(1, i, ctx(), e)); await x.settle(0); assert.equal(await o.slots.stored(x.api, 1, i, e), true, `${o.key} ${i + 1}`);
      before.set(e, U.placeAddr(o.key, 0, i) - U.MEMORY.rhythm); same(onCard(a), before, `only ${o.key} ${i + 1} changed on the card`); clear(a);
    }
    same(internal(a), inside);
    // the card's switch on Protect
    a.cardProtect = true; const kept = onCard(a), e = random('tone', 'Not kept'); x.send(N.slots.store(1, 3, ctx(), e)); await assert.rejects(N.slots.stored(x.api, 1, 3, e), /RAM card/);
    assert.equal(popup(a), 'RAM Card Memory Protect On!'); same(onCard(a), kept); a.press('EXIT'); await sleep(1500); clear(a);
  } finally { x.stop(); }
  // no card
  const n = await unit('1.19', { fill: sim.mem }), y = app(n);
  try {
    await y.fetch('system'); await assert.rejects(P.slots.fetch(y.api, 1, 0), /RAM card does not answer/); await sleep(500); assert.equal(popup(n), 'No RAM Card!');
    n.press('EXIT'); await sleep(800); clear(n); assert.equal(U.getName(await P.slots.fetch(y.api, 0, 0)), 'Demo 1');
  } finally { y.stop(); }
});

test('OS 1.19 through the app: a whole dump, and back into a D-70 with OS 1.12 and another Unit Number', skip, async () => {
  const sim = demo(), u = await unit('1.19', { card: true, fill: sim.mem }), x = app(u); let dump;
  try {
    await x.fetch('system'); const steps = fullDumpSteps(d70), t0 = performance.now(), r = await runFullDump({ transport: x.t, client: x.client, ctx: x.g.ctx }, steps), took = (performance.now() - t0) / 1000;
    dump = r.messages.filter((raw) => raw[4] === 0x42); const sizes = [1, 8, 11, 1, 61, 44, 31, 11, 1, 61, 44, 31]; // messages of 256 values
    assert.deepEqual(r.results.map((y) => y.messages.filter((raw) => raw[4] === 0x42).length), sizes); assert.ok(took < 110, `${Math.round(took)} s`); await sleep(400); clear(u);
    const all = new Uint8Array(U.END).fill(255); for (const raw of dump) { const y = U.parse(raw); all.set(y.data, y.addr); }
    same(all.slice(0, U.SIZE.system), peek(u, 0, U.SIZE.system)); same(all.slice(U.LIVE.userset, U.MEMORY.rhythm), played(u)); same(all.slice(U.MEMORY.rhythm, U.MEMORY.rhythm + U.CARD), internal(u)); same(all.slice(U.MEMORY.rhythm + U.CARD), onCard(u));
    const items = d70.libraryItems(dump); assert.equal(items.length, 1 + 27 + 2 * 331); assert.ok(items.every((y) => y.object));
  } finally { x.stop(); }
  const o = await unit('1.12', { dev: 5 }), y = app(o);
  try {
    await y.fetch('system'); assert.equal(y.g.deviceId, 5);
    const inside = dump.filter((raw) => U.N3(raw.slice(5, 8)) < U.MEMORY.rhythm + U.CARD), out = inside.flatMap((raw) => (d70.skipOnSend(raw) ? [] : d70.rewriteOnSend(raw, y.g.ctx) ?? [raw]));
    assert.ok(out.every((raw) => raw[2] === 5 && raw[4] === 0x12)); y.send(out); await y.settle(0); const want = internal(u); await landed(o, U.MEMORY.rhythm + U.CARD - 62, want.slice(-62), 'the last tone'); await sleep(500); clear(o);
    same(internal(o), want, 'the memory'); same(played(o), played(u), 'what is played');
    const setup = peek(u, 0, U.SIZE.system); setup[2] = 5; same(peek(o, 0, U.SIZE.system), setup, 'the setup, with its own Unit Number'); assert.equal(peek(o, 3, 1)[0], 1, 'Exclusive Rx stays on');
  } finally { y.stop(); }
});

// ------------------------------------------------------------------ the unit's sliders
// A Tone Palette slider that is not at its value waits until it passes it, and the OS takes a value that a message moved past
// the slider's position for that: it writes the slider's position there. The editor sends such settings twice.
test('OS 1.19 through the app: what the unit\'s sliders reach stays as the editor sent it', skip, async () => {
  const sim = demo(), u = await unit('1.19', { fill: sim.mem }); u.sliders = Array(8).fill(0x155); u.ms(400); // the four sliders a third up: 42 of 127
  const x = app(u), ctx = () => x.g.ctx, slid = (key, re) => obj(key).params.filter((q) => re.test(q.key));
  const ends = (key, base, re, top) => { const d = Uint8Array.from(base), { min, max } = U.limits(key); for (const q of slid(key, re)) d[q.offset] = (top ? max : min)[q.offset]; return d; };
  const held = async (addr, d, msg) => { await x.settle(400); same(peek(u, addr, d.length), d, msg); clear(u); };
  try {
    await x.fetch('system'); T.target.set('0'); const live = U.liveAddr('patch', 0), level = byKey('patch', 't0_level');
    // the OS alone: one message takes the level of tone L-1 below its slider, and the slider takes it
    assert.equal(peek(u, live + level.offset, 1)[0], 100); feed(u, [U.write(16, live + level.offset, [10])[0]], { quiet: 300 }); assert.equal(peek(u, live + level.offset, 1)[0], 42, 'the slider took the value');
    // the editor: one setting, then the whole patch, on the play screen (the sliders are the levels of the four tones)
    let d = (await x.fetch('patch')).slice(); const l2 = byKey('patch', 't1_level'); d[l2.offset] = 10; x.send(T.sendParam(l2, 10, d, ctx())); await held(live, d, 'Level of tone L-2');
    const all = /^t\d_(level|pan|kshift|ftune|cutoff|reso|attack|release)$/;
    d = ends('patch', d, all, false); x.send(T.sendAll.build(d, ctx())); await held(live, d, 'a patch with every tone setting at its lowest');
    // and with each of the palette's other settings on the sliders
    for (const [keys, k] of [[['CUTOFF'], 'cutoff'], [['RESONANCE'], 'reso'], [['ATTACK'], 'attack'], [['RELEASE'], 'release'], [['PAN'], 'pan'], [['TUNING'], 'kshift'], [['TUNING'], 'ftune'], [['LEVEL'], 'level']]) {
      for (const key of keys) u.press(key); u.ms(300);
      for (const top of [true, false]) { d = ends('patch', d, all, top); x.send(T.sendAll.build(d, ctx())); await held(live, d, `${k}: a whole patch, ${top ? 'highest' : 'lowest'}`); }
      const q = byKey('patch', `t2_${k}`); d = d.slice(); d[q.offset] = U.limits('patch').max[q.offset]; x.send(T.sendParam(q, 0, d, ctx())); await held(live, d, `${k} of tone U-3 alone`);
    }
    // a stored patch played onto the part: read, sent with its tones
    await T.slots.play(x.api, 0, 60); await held(live, sim.get('patch', 0, 60), 'a stored patch');
    // the MIDI OUT screen (Volume, then Transpose with TUNING) and the Reverb and Chorus screens
    let e = (await x.fetch('performance')).slice(); const at = U.liveAddr('performance'), fx = /^(z\d_(vol|xpose)|rv(Type|Time|Level|Fb)|ch(Level|Rate|Depth|Fb))$/;
    for (const [keys, k] of [[['MIDI OUT'], 'z1_vol'], [['TUNING'], 'z3_xpose'], [['EXIT', 'EFFECT/CTRL'], 'rvTime'], [['EFFECT/CTRL'], 'chDepth']]) {
      for (const key of keys) u.press(key); u.ms(300);
      for (const top of [true, false]) { e = ends('performance', e, fx, top); x.send(P.sendAll.build(e, ctx())); await held(at, e, `${k}: a whole performance, ${top ? 'highest' : 'lowest'}`); }
      const q = byKey('performance', k); e = e.slice(); e[q.offset] = U.limits('performance').max[q.offset]; x.send(P.sendParam(q, 0, e, ctx())); await held(at, e, `${k} alone`);
    }
  } finally { x.stop(); T.target.set('0'); }
});

// ------------------------------------------------------------------ what the editor never sends
test('OS 1.19: the messages the editor never sends, and what the unit does with them', skip, async () => {
  const sim = demo(), ask = () => U.ask(16, U.LIVE.userset, 5), fresh = () => unit('1.19', { fill: sim.mem }), ctx = { deviceId: 16 };
  const dt1 = (addr, data, dev = 16) => { const b = [...U.A3(addr), ...data]; return Uint8Array.from([0xf0, 0x41, dev, 0x39, 0x12, ...b, (128 - (b.reduce((s, v) => s + v, 0) % 128)) & 127, 0xf7]); };
  const word = (cmd) => Uint8Array.from([0xf0, 0x41, 16, 0x39, cmd, 0xf7]);
  const refused = (raw) => { assert.ok(d70.skipOnSend(raw), 'skipped in a file sent to the unit'); assert.equal(d70.rewriteOnSend(raw, ctx), null); };
  // Exclusive Rx off: the unit hears no message any more
  let u = await fresh(); assert.equal(feed(u, [ask()], { quiet: 300 }).length, 1); feed(u, [U.ACK(16)], { quiet: 200 }); feed(u, [U.ACK(16)], { quiet: 200 });
  feed(u, [dt1(3, [0])], { quiet: 300 }); assert.equal(peek(u, 3, 1)[0], 0); assert.equal(feed(u, [ask()], { quiet: 1500 }).length, 0, 'deaf'); refused(dt1(3, [0]));
  // Unit Number: it answers on another number from then on
  u = await fresh(); feed(u, [dt1(2, [7])], { quiet: 300 }); assert.equal(feed(u, [ask()], { quiet: 1500 }).length, 0); assert.equal(feed(u, [U.ask(7, U.LIVE.userset, 5)], { quiet: 300 })[0][2], 7); refused(dt1(2, [7]));
  // a setup sent whole goes around the two
  const whole = dt1(0, Array.from(random('system'))), around = d70.rewriteOnSend(whole, ctx); assert.equal(d70.skipOnSend(whole), null); assert.deepEqual(around.map((raw) => [U.parse(raw).addr, U.parse(raw).data.length]), [[0, 2], [4, 164]]);
  // from 04 55 59 on: text straight onto the display, and the commands that write what is played into the memory
  u = await fresh(); feed(u, [dt1(U.END, [...'Hello'].map((c) => c.charCodeAt(0)))], { quiet: 400 }); assert.match(screen(u), /Hello/); refused(dt1(U.END, [72])); refused(dt1(U.END + 400, [0]));
  assert.deepEqual(U.write(16, U.END - 1, [1, 2]), [], 'no data message is built past the end'); assert.deepEqual(U.write(16, U.END, [1]), []);
  // words of a transfer outside one, and commands it does not know: a message that waits for EXIT
  for (const [raw, says] of [[word(0x43), 'Exclusive Communication Error!'], [word(0x45), 'Exclusive Communication Error!'], [word(0x4f), 'Exclusive Communication Error!'], [Uint8Array.from([0xf0, 0x41, 16, 0x39, 0x23, 0x12, 7, 0, 0x70, 0x09, 0xf7]), 'Exclusive Data Error!']]) {
    u = await fresh(); feed(u, [raw], { quiet: 500 }); assert.equal(popup(u), says); refused(raw);
  }
  // other makers' and other models' messages pass it by
  u = await fresh(); feed(u, [Uint8Array.from([0xf0, 0x41, 16, 0x16, 0x12, 0, 0, 0, 1, 0x7f, 0xf7]), Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), dt1(0, [1], 3)], { quiet: 500 }); assert.equal(popup(u), null); assert.equal(u.out.length, 0, 'no identity reply');
  // everything the editor itself builds stays inside the map and off the two settings
  const mine = [];
  for (const o of d70.objects) { const d = random(o.key); mine.push(...o.sendAll.build(d, ctx)); for (const p of o.params) { const m = o.sendParam(p, 0, d, ctx); if (m) mine.push(...m); } for (const f of [o.nameField ?? []].flat()) mine.push(...f.send(d, ctx)); if (o.slots) for (const bank of o.slots.banks) mine.push(...o.slots.store(bank[0], o.slots.count - 1, ctx, d)); }
  assert.ok(mine.length > 3000); for (const raw of mine) { const y = U.parse(raw); assert.ok(y && raw[4] === 0x12 && y.addr + y.data.length <= U.END && (y.addr > 3 || y.addr + y.data.length <= 2), `${y?.addr}`); }
  for (const r of d70.requests) { const raw = r.bytes(ctx); assert.equal(raw[4], 0x41); assert.ok(U.N3(raw.slice(5, 8)) + U.N3(raw.slice(8, 11)) <= U.END); }
});
