// The U-20 editor against the unit's own operating system (1.03, 3.03) run in tools/roland/la/u220.mjs: every setting with the
// display's texts, the tones, the chords, the bits no setting uses, the RAM card, and reading, storing, playing and whole dumps through
// the app's own queue in real time. The U-220 is in roland-u220-emu.test.js. Skipped without the images in re/roland/u220 and re/roland/u110.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBankNames } from '../js/devices/generic/objects.js';
import { fullDumpSteps, runFullDump } from '../js/devices/generic/fulldump.js';
import {
  U, u20, skip, unit, app, obj, byKey, context, values, list, rnd, random, same, sysexOf, live, place, memory, inMemory, clean, fill, scramble, moveTo, held, areaOf, nameAt, play, STORE,
  readParam, writeParam, everySetting, tonesAndNumbers, freeBitsAreSilent,
} from './helpers/roland-u220-unit.js';

const of = (k) => obj(u20, k), C = (k, d) => clean(u20, k, d), CARD = 2; // bit 1 of 12D9h: the sound patch being played came from the card
/** The card's chords under names of their own. */
const cardChords = (u) => { for (let i = 0; i < 8; i++) { const at = STORE.u20.chord + U.CHORD * i; u.ramCard.set(U.withName(u.ramCard.slice(at, at + U.CHORD), `Card chord ${i + 1}`), at); } };

for (const v of ['1.03', '3.03']) test(`OS ${v}: every setting in its place, as the display writes it`, skip, () => everySetting(v));
test('OS 3.03: the tones, internal and of two cards, and the numbers of a patch', skip, (t) => tonesAndNumbers('3.03', t));
test('OS 3.03: the bits no setting uses change nothing that is heard', skip, async () => { assert.deepEqual(await freeBitsAreSilent('3.03'), [55, 38, 38, 10]); });

test('U-20: chords, what the keys send', skip, async () => {
  const m = await unit('3.03'), Ch = of('chord'), K = of('keyboard'), ctx = context(); fill(m, u20);
  for (const n of [0, 1]) {
    Ch.target.set(String(n)); let d = random(Ch); m.midi(Ch.toSyx(d, ctx), { gap: 15, quiet: 400 }); same(live(m, 'chord', U.CHORD, n), d);
    for (const p of Ch.params.filter((_, i) => i % 7 === 0)) { const y = values(p)[1 + rnd(97)]; writeParam(d, p, y); const out = Ch.sendParam(p, y, d, ctx); m.midi(out, { gap: 3, quiet: 60 }); for (let i = 0; i < 400 && live(m, 'chord', U.CHORD, n).some((x, k) => x !== d[k]); i++) m.ms(10); same(live(m, 'chord', U.CHORD, n), d, `${p.key} ${y}`); }
    const e = Ch.nameField.set(d, 'My chord'); m.midi([Ch.nameField.send(e, ctx)], { quiet: 100 }); same(live(m, 'chord', U.CHORD, n), e);
  }
  Ch.target.set('0'); const c = Ch.init(); [[4, [-8, 7, 11]], [0, [0, 4, 7]]].forEach(([k, s]) => s.forEach((x, i) => writeParam(c, byKey(Ch, `n${k}_${i}`), x))); m.midi(Ch.toSyx(c, ctx), { gap: 15, quiet: 300 });
  // the keyboard with chord 1 on: the notes of the key's own list, from the C of the octave played
  const k = K.init(); for (const [f, y] of [['txCh', 4], ['arpCh', 17], ['chordOn', 1], ['chTrig1', 0], ['vSens', 127]]) writeParam(k, byKey(K, f), y); m.midi(K.toSyx(k, ctx), { gap: 15, quiet: 400 }); same(live(m, 'keyboard', U.KEYBOARD), k);
  const key = (note, on) => { m.out = []; m.event(note | (on ? 0x80 : 0), on ? 100 : 0); m.ms(150); const o = m.out.filter((b) => b !== 0xfe), notes = []; let i = 0; while (i < o.length) { if (o[i] & 0x80) i++; if (o[i + 1]) notes.push(o[i]); i += 2; } return notes; };
  const got = key(12 + 4, true); key(16, false); assert.deepEqual(got.map((n) => n % 12).sort((a, b) => a - b), [4, 7, 11]); assert.deepEqual([...got].sort((a, b) => a - b).map((n, _, l) => n - l[0]), [0, 15, 19]);
});

test('U-20: program changes choose from the RAM card too, and numbers then load from it', skip, async () => {
  for (const v of ['3.03', '1.03']) {
    const m = await unit(v), P = of('performance'), K = of('keyboard'), S = of('system'), ctx = context(); fill(m, u20); cardChords(m);
    let s = live(m, 'system', 6); const kb = byKey(S, 'kbCtrl'); writeParam(s, kb, 13); m.midi(list(S.sendParam(kb, 13, s, ctx)), { quiet: 300 }); same(live(m, 'system', 6), s);
    const pc = (ch, n) => m.midi([[0xc0 | ch, n]], { quiet: 1200 }), ctrl = readParam(s, byKey(S, 'ctrl')), timbre = (bank, n) => U.getName(place(m, of('patch'), bank, n));
    // sound patches: 1-64 internal, 65-128 on the card, each with the timbres and the rhythm set of its own memory
    for (const [n, bank] of [[5, 0], [71, 1], [127, 1], [0, 0]]) { pc(ctrl, n); const d = place(m, P, bank, n & 63); same(live(m, 'performance', U.PATCH), d, `${v} program ${n + 1}`); assert.equal(m.fixed[0x2d9] & CARD, bank * CARD); for (const p of U.PARTS) assert.equal(nameAt(m, 0x1480 + 32 * p), timbre(bank, readParam(d, byKey(P, `p${p}_timbre`)))); assert.equal(nameAt(m, 0x1540), `Demo kit ${(n & 3) + 1 + 4 * bank}`); }
    // a number sent while a card patch plays loads from the card; a patch block changes nothing of that
    pc(ctrl, 71); let d = live(m, 'performance', U.PATCH); m.midi(list(P.toSyx(d, ctx)), { gap: 30, quiet: 200 }); const p = byKey(P, 'p0_timbre'); d = d.slice(); writeParam(d, p, 9); m.midi(list(P.sendParam(p, 9, d, ctx)), { quiet: 300 }); assert.equal(nameAt(m, 0x1480), timbre(1, 9)); assert.notEqual(timbre(1, 9), timbre(0, 9));
    // keyboard patches the same, with their chords
    for (const [n, bank] of [[3, 0], [67, 1], [0, 0]]) { pc(13, n); same(live(m, 'keyboard', U.KEYBOARD), place(m, K, bank, n & 63)); assert.equal(m.fixed[0x2d9] & 1, bank); assert.equal(nameAt(m, 0x1a80), `${bank ? 'Card' : 'Demo'} chord ${(n & 7) + 1}`); assert.equal(nameAt(m, 0x1af0), `${bank ? 'Card' : 'Demo'} chord ${((n + 1) & 7) + 1}`); }
    pc(13, 67); let k = live(m, 'keyboard', U.KEYBOARD); const q = byKey(K, 'chord1'); k = k.slice(); writeParam(k, q, 5); m.midi(list(K.sendParam(q, 5, k, ctx)), { quiet: 300 }); assert.equal(nameAt(m, 0x1a80), 'Card chord 6');
  }
});

test('U-20: a patch chosen on its panel reaches the pages (SysEx Patch Dump)', skip, async () => {
  const m = await unit('3.03'), K = of('keyboard'), Ch = of('chord'), S = of('system'), ctx = context(); fill(m, u20);
  const s = live(m, 'system', 6), dump = byKey(S, 'dump'); writeParam(s, dump, 1); m.midi(list(S.sendParam(dump, 1, s, ctx)), { quiet: 300 }); same(live(m, 'system', 6), s);
  m.out = []; m.press(0x4a, 60, 1500); assert.equal(sysexOf(m.out).length, 0, 'nothing in the first 1.5 s: the unit waits for the choice to settle'); m.ms(1200); const msgs = sysexOf(m.out); assert.equal(nameAt(m, 0x1400), 'Demo keys 3'); assert.ok(msgs.length >= 3, `${msgs.length} messages`);
  let k = K.init(); const c = [Ch.init(), Ch.init()];
  try { for (const raw of msgs) { assert.ok(u20.recognise(raw)); k = K.receive(raw, k) ?? k; for (const n of [0, 1]) { u20._test.setChord(n); c[n] = Ch.receive(raw, c[n]) ?? c[n]; } } } finally { u20._test.setChord(0); }
  same(k, C('keyboard', live(m, 'keyboard', U.KEYBOARD))); for (const n of [0, 1]) same(c[n], C('chord', live(m, 'chord', U.CHORD, n)), `chord ${n + 1}`); assert.equal(U.getName(c[0]), 'Demo chord 3'); assert.match(u20.describe(msgs[0]), /keyboard patch/i);
  // the same for a sound patch (43 puts the number keys on sound patches): the patch, its six timbres and its rhythm set
  const P = of('performance'), T = of('patch'), R = of('rhythm'); m.press(0x43, 60, 300); m.out = []; m.press(0x4d, 60, 5000); const sound = sysexOf(m.out); assert.equal(nameAt(m, 0x1430), 'Demo 6'); assert.equal(sound.length, 21);
  let pa = P.init(), r = R.init(); const t = U.PARTS.map(() => T.init());
  try { for (const raw of sound) { assert.ok(u20.recognise(raw)); pa = P.receive(raw, pa) ?? pa; r = R.receive(raw, r) ?? r; for (const n of U.PARTS) { u20._test.setTimbre(n); t[n] = T.receive(raw, t[n]) ?? t[n]; } } } finally { u20._test.setTimbre(0); }
  same(pa, C('performance', live(m, 'performance', U.PATCH))); same(r, C('rhythm', live(m, 'rhythm', U.RHYTHM)), 'rhythm set'); for (const n of U.PARTS) same(t[n], C('patch', live(m, 'patch', U.TIMBRE, n)), `timbre of part ${n + 1}`);
});

test('U-20 through the app: reads, stores and plays, internal and RAM card', skip, async () => {
  const u = await unit('3.03'), [P, T, R, K, Ch, S] = ['performance', 'patch', 'rhythm', 'keyboard', 'chord', 'system'].map(of); fill(u, u20); cardChords(u);
  moveTo(u, 9); u.midi([[0xcf, 9]], { quiet: 1200 }); u.press(0x4a, 60, 600); assert.equal(nameAt(u, 0x1430), 'Demo 10'); assert.equal(nameAt(u, 0x1400), 'Demo keys 3');
  const x = app(u, u20), ctx = () => x.g.ctx, patchNow = () => C('performance', live(u, 'performance', U.PATCH)), from = (bank, d) => { for (const p of U.PARTS) assert.equal(nameAt(u, 0x1480 + 32 * p), U.getName(place(u, T, bank, readParam(d, byKey(P, `p${p}_timbre`)))), `timbre of part ${p + 1}`); assert.equal(nameAt(u, 0x1540), U.getName(place(u, R, bank, readParam(d, byKey(P, 'r_set'))))); };
  try {
    same(await x.load('system'), live(u, 'system', 6)); assert.equal(x.g.deviceId, 9); assert.match(String(x.said[0]), /SysEx Device ID 10/);
    for (const [k, n] of [['performance', 0], ['patch', 3], ['rhythm', 0], ['keyboard', 0], ['chord', 1]]) { of(k).target?.set(String(n)); same(await x.load(k), C(k, live(u, k, of(k).size, n)), k); of(k).target?.set('0'); }
    assert.equal(U.getName(x.g.objectData.chord), 'Demo chord 4'); assert.equal(U.getName(x.g.objectData.patch), U.TONES[(9 * 6 + 3) % 128]);
    for (const bank of [0, 1]) await readBankNames(x.g, Ch, bank); assert.equal(x.g.slotNames.chord.get('0:3'), 'Demo chord 4'); assert.equal(x.g.slotNames.chord.get('1:3'), 'Card chord 4');
    // stores on the card: that place alone, read back; the internal memory stays
    for (const [o, i] of [[P, 5], [T, 100], [K, 63], [Ch, 7], [R, 2]]) {
      const card = memory(u, 1), own = memory(u), d = U.withName(random(o), `Card ${o.key}`); x.send(o.slots.store(1, i, ctx(), d)); assert.equal(await o.slots.stored(x.api, 1, i, d), true, `${o.key} ${i + 1}`);
      card.set(C(o.key, d), inMemory(u, o.key, i, o.size)); same(memory(u, 1), card, `only ${o.key} ${i + 1} of the card changed`); same(memory(u), own, 'the internal memory as it was');
    }
    // a protected card takes nothing, and the editor finds out; without a card it says so (the U-20 looks at its card slot a few times a second)
    u.protect = true; let card = memory(u, 1), d = U.withName(random(T), 'Kept out'); x.send(T.slots.store(1, 3, ctx(), d)); assert.equal(await T.slots.stored(x.api, 1, 3, d), false); same(memory(u, 1), card); u.protect = false;
    const slot = u.ramCard; u.ramCard = null; await x.settle(500); await assert.rejects(T.slots.fetch(x.api, 1, 0), /RAM card does not answer/); same(await T.slots.fetch(x.api, 0, 0), place(u, T, 0, 0)); u.ramCard = slot; await x.settle(1500);
    // a card patch is chosen as on the panel: the U-20 loads its timbres and rhythm set from the card, and numbers sent later too
    let t0 = performance.now(); await P.slots.play(x.api, 1, 7); assert.ok(performance.now() - t0 < 3000); await x.settle(); d = C('performance', place(u, P, 1, 7)); same(patchNow(), d); same(x.g.objectData.performance, d); assert.equal(u.fixed[0x2d9] & CARD, CARD); from(1, d);
    const p = byKey(P, 'p1_timbre'); d = d.slice(); writeParam(d, p, 100); x.send(P.sendParam(p, 100, d, ctx())); await x.settle(); assert.equal(nameAt(u, 0x14a0), 'Card patch');
    // control channel Off: the editor sends the patch and its timbres and rhythm set themselves (the U-20 would take them from the card).
    // After the rhythm set the U-20 looks up every tone for about a second: the note waits for that
    const s = x.g.objectData.system.slice(), ch = byKey(S, 'ctrl'), on = readParam(s, ch); writeParam(s, ch, 16); x.send(S.sendParam(ch, 16, s, ctx())); x.g.setObjectData('system', s); await x.settle(100); same(live(u, 'system', 6), s);
    await P.slots.play(x.api, 0, 3); await x.settle(1500); d = C('performance', place(u, P, 0, 3)); same(patchNow(), d); assert.equal(u.fixed[0x2d9] & CARD, CARD, 'blocks leave the memory in use as it was'); from(0, d); const sent = play(u, 60, 0); assert.notEqual(sent, '');
    // on again: the same patch by program change sounds the same
    writeParam(s, ch, on); x.send(S.sendParam(ch, on, s, ctx())); x.g.setObjectData('system', s); await x.settle(100);
    await P.slots.play(x.api, 0, 3); await x.settle(); same(patchNow(), d); assert.equal(u.fixed[0x2d9] & CARD, 0); from(0, d); assert.equal(play(u, 60, 0), sent, 'sent as blocks or loaded by the U-20: the same waves');
    // a part on the control channel: a program change would change its timbre too, so this patch goes as blocks
    d = C('performance', U.withName(P.init(), 'On ctrl ch')); writeParam(d, byKey(P, 'p0_ch'), on); writeParam(d, byKey(P, 'p0_timbre'), 77); u.ram.set(d, STORE.u20.performance + U.PATCH * 10);
    await P.slots.play(x.api, 0, 10); await x.settle(); same(patchNow(), d); assert.equal(nameAt(u, 0x1480), U.getName(place(u, T, 0, 77)));
    // a keyboard patch of the card with its chords, changed at once
    await K.slots.play(x.api, 1, 3); let k = x.g.objectData.keyboard.slice(); same(k, C('keyboard', place(u, K, 1, 3)));
    for (const q of K.params.filter((y) => y.group === 'Keys' && !y.options).slice(0, 4)) { const y = values(q).at(-1); writeParam(k, q, y); x.send(K.sendParam(q, y, k, ctx())); }
    await x.settle(); same(C('keyboard', live(u, 'keyboard', U.KEYBOARD)), C('keyboard', k)); assert.equal(nameAt(u, 0x1a80), 'Card chord 4'); assert.equal(nameAt(u, 0x1af0), 'Card chord 5');
    assert.equal(u.cpu.overruns, 0); assert.ok(!u.lines().join('').includes('Buffer'), u.lines().join('|'));
  } finally { x.stop(); }
});

test('U-20 OS 1.03 through the app: silent until Rx SysEx is On, then reads, stores, plays', skip, async () => {
  const u = await unit('1.03'), [P, T, R] = ['performance', 'patch', 'rhythm'].map(of); fill(u, u20); u.fixed[0x3e5] &= ~0x20; const x = app(u, u20), ctx = () => x.g.ctx;
  try {
    await assert.rejects(x.load('system'), /The U-20 does not answer\. Set Rx SysEx to On \(EDIT > Setup > MIDI > Common\)\./); u.fixed[0x3e5] |= 0x20;
    same(await x.load('system'), live(u, 'system', 6)); same(await x.load('performance'), C('performance', live(u, 'performance', U.PATCH)));
    for (const [o, bank, i] of [[P, 0, 0], [R, 1, 3], [T, 1, 127]]) { const d = U.withName(random(o), `New ${o.key}`); x.send(o.slots.store(bank, i, ctx(), d)); assert.equal(await o.slots.stored(x.api, bank, i, d), true, o.key); same(place(u, o, bank, i), C(o.key, d)); }
    for (const [bank, i] of [[0, 20], [1, 7]]) { await P.slots.play(x.api, bank, i); await x.settle(); const d = place(u, P, bank, i); same(C('performance', live(u, 'performance', U.PATCH)), C('performance', d)); assert.equal(u.fixed[0x2d9] & CARD, bank * CARD); for (const p of U.PARTS) assert.equal(nameAt(u, 0x1480 + 32 * p), U.getName(place(u, T, bank, readParam(d, byKey(P, `p${p}_timbre`))))); }
    assert.equal(u.cpu.overruns, 0);
  } finally { x.stop(); }
});

test('U-20 through the app: a whole dump without a RAM card', skip, async () => {
  const u = await unit('3.03', [], false), L = u20._test.L; scramble(u, u20); u.midi([[0xcf, 7]], { quiet: 1200 }); u.press(0x4b, 60, 600);
  const x = app(u, u20);
  try {
    await x.load('system'); const steps = fullDumpSteps(u20), t0 = performance.now(), r = await runFullDump({ transport: x.t, client: x.client, ctx: x.g.ctx }, steps), took = (performance.now() - t0) / 1000;
    assert.deepEqual(r.results.map((y) => y.count), steps.map((y) => (y.group === 'RAM card' ? 0 : y.expect))); assert.equal(steps.filter((y) => y.group === 'RAM card' && y.optional && y.silentOk).length, 5); assert.ok(took < 75, `${Math.round(took)} s`);
    const got = held(u20, r.messages); assert.equal(got.size, L.areas.filter((a) => !a.bank).length); for (const [k, d] of got) same(d, areaOf(u, L.areas[k]), `${L.areas[k].key} ${L.areas[k].live ? 'played' : 'memory'}`);
  } finally { x.stop(); }
});

test('U-20 through the app: the RAM card in a whole dump', skip, async () => {
  const u = await unit('3.03'), L = u20._test.L; scramble(u, u20); const x = app(u, u20);
  try {
    await x.load('system'); const steps = fullDumpSteps(u20).filter((y) => y.group === 'RAM card'), r = await runFullDump({ transport: x.t, client: x.client, ctx: x.g.ctx }, steps);
    assert.deepEqual(r.results.map((y) => y.count), steps.map((y) => y.expect)); const got = held(u20, r.messages); assert.equal(got.size, 5); for (const [k, d] of got) { assert.equal(L.areas[k].bank, 1); same(d, areaOf(u, L.areas[k]), `${L.areas[k].key} of the card`); }
  } finally { x.stop(); }
});

test('U-20 through the app: a whole dump goes into OS 1.03, memory and RAM card', skip, async () => {
  const sim = u20.simulate(), L = u20._test.L, dump = fullDumpSteps(u20).flatMap((y) => sim.handle(Uint8Array.from(y.bytes(context())))).map((m) => Uint8Array.from(m));
  const u = await unit('1.03'); moveTo(u, 2); const x = app(u, u20);
  try {
    await x.load('system'); assert.equal(x.g.deviceId, 2); const out = dump.flatMap((raw) => (u20.skipOnSend(raw) ? [] : u20.rewriteOnSend(raw, x.g.ctx) ?? [raw])); assert.equal(out.length, dump.length);
    x.send(out); await x.settle(1200); assert.equal(u.cpu.overruns, 0); assert.ok(!u.lines().join('').includes('Buffer'), u.lines().join('|'));
    L.areas.forEach((a, k) => { if (a.key !== 'system') same(areaOf(u, a), sim.state.area[k], `${a.key} ${a.live ? 'played' : a.bank ? 'card' : 'memory'}`); });
    const s = sim.state.setup().slice(); s[5] = (s[5] & ~31) | 2; same(live(u, 'system', 6), s, 'the setup, but for the device ID in use');
  } finally { x.stop(); }
});
