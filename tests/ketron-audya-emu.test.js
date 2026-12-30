// Ketron Audya: its own OS 5.4C (V850, tools/ketron/audya.mjs) takes the editor's messages, whole ones, at its MIDI inputs 1 (GM) and 2 (keyboard). Skipped without
// the image of the OS (re/, not in the repository; other place: KETRON_AUDYA_IMAGE). Where each setting lands: docs/devices/ketron-audya.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Audya, present } from '../tools/ketron/audya.mjs';
const def = (await import('../js/devices/defs/ketron-audya.js')).default, T = def._test, { PAGES, BANKS } = T, opt = { skip: present() ? false : 'no OS image' };
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const choices = (p, d) => (p.dynamic?.(d).options ?? p.options)?.map(([v]) => v) ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
function chance(k) { const d = PAGES[k].init(); for (const p of PAGES[k].params) { const l = choices(p, d), v = l[rnd(l.length)]; if (p.set) p.set(d, v); else d[p.offset] = v; } return d; }
let m, start; const unit = () => { if (!m) { m = new Audya().boot(); start = m.save(); } return m.load(start); };
const put = (port, l, after = 3e4) => { for (const b of l) m.midi(port, [...b], after); m.run(2e6); };
const VOICE = BANKS.length, KIND = { voice: 0, drum: 1, groove: 1 };

test('whole pages of parts at both inputs: channels, sound, bank, kind, volume, pan, sends', opt, () => {
  for (const [k, port, base] of [['gm', 1, 0x124cf68], ['keyboard', 2, 0x124bab0]]) {
    const P = PAGES[k], d = chance(k); unit(); put(port, T.allOf(k, d), 2e4); let n = 0;
    P.parts.forEach((part, i) => {
      const row = base + 20 * part.id, at = (o) => m.r8(row + o), g = (key) => { const o = P.at(i, key); return o === undefined ? undefined : d[o]; }, bank = g('bank'), full = !['left', 'right'].includes(part.kind);
      const is = (o, want, what) => { if (want === undefined) return; n++; assert.equal(at(o), want, `${k} ${part.title} ${what}`); };
      is(0, g('tx'), 'send'); is(1, g('rx'), 'receive'); is(8, g('pan'), 'pan'); if (k === 'gm') { is(2, (g('shift') - 64) & 255, 'shift'); is(14, KIND[BANKS[bank]?.kind] ?? 2, 'kind'); }
      if (full) { is(7, g('volume'), 'volume'); is(9, g('expression'), 'expression'); is(10, g('reverb'), 'reverb'); is(11, g('effect'), 'effect'); }
      if (part.kind !== 'right' && bank !== undefined && bank !== VOICE) { is(4, g('sound'), 'sound'); is(5, BANKS[bank].bank, 'bank'); }
    });
    assert.ok(n > 150, String(n));
    // filter, envelope, LFO, FM, tuning, bend, mode and portamento: the block of the part in the sound engine (43E bytes, ordered by the part's number)
    const B = k === 'gm' ? 0x125bd1c : 0x12578f0, cell = { cutoff: 0x3e, resonance: 0x3f, attack: 0x81, decay: 0x82, sustain: 0x89, release: 0x84, 'lfo1.rate': 0x26, 'lfo1.pitch': 0x27, 'lfo1.delay': 0x28, 'lfo2.rate': 0x2e, 'lfo2.delay': 0x2f, 'lfo2.filter': 0x30, 'lfo2.level': 0x31, fm1: 0x4e, fm2: 0x4f, fm3: 0x50, fm4: 0x51, range: 0x39f, fine: 0x3a0, coarse: 0x3a1, mono: 0x3c0, porta: 0x3c1, portatime: 0x3c2 }; let t = 0;
    P.parts.forEach((part, i) => {
      if (!part.takes.includes('f') || (k === 'gm' && BANKS[d[P.at(i, 'bank')]]?.kind !== 'voice')) return;
      for (const [key, o] of Object.entries(cell)) { const at = P.at(i, key); if (at === undefined) continue; t++; assert.equal(m.r8(B + part.id * 0x43e + o), d[at], `${k} ${part.title} ${key}`); }
    });
    assert.ok(t > 100, String(t));
  }
});

test('the Voicetron takes every setting at both inputs', opt, () => {
  const P = PAGES.voicetron, d = chance('voicetron'); d[P.at.channel] = 5;
  for (const [port, way] of [[1, T.sx(0x33, 4, 1)], [2, T.sx(0x13, 0x14, 5)]]) {
    unit(); put(port, [way]); put(port, T.allOf('voicetron', d), 2e4); let n = 0;
    for (const w of P.wires) { const x = /^n(\d+)\.(\d+)$/.exec(w.key); if (!x || w.once) continue; n++; if (/^n96\.1[23]$/.test(w.key)) continue; /* the two limit each other */ assert.equal(m.r8(0x1264fba + 64 * (x[1] - 96) + Number(x[2])), d[w.at[0]], `port ${port} ${w.key}`); }
    assert.ok(n > 110, String(n));
  }
});

test('effects, master and microphone settings, one by one', opt, () => {
  const at = { effects: { 'right.rev': 0x1252ee8, 'right.cho': 0x1253030, 'right.echo': 0x12532a8, 'right.dist': 0x12530e0, 'left.rev': 0x1252e50, 'left.cho': 0x1252f80, 'left.echo': 0x12533b0, 'left.dist': 0x125318c, 'cho.level': 0x1252f81, 'cho.delay': 0x1252f82, 'cho.feed': 0x1252f83, 'cho.rate': 0x1252f86, 'cho.depth': 0x1252f87, 'echo.time': 0x12533b2, 'echo.volume': 0x12533b1, 'echo.feed': 0x12533b3, 'echo.filter': 0x12533b4, 'dist.level': 0x125318f, 'dist.tone': 0x1253190, 'dist.reso': 0x1253191, 'eq.type': 0x1252e22, 'eq.wave': 0x12534b8, 'eq.wavetype': 0x12534c2 },
    master: { split: 0x12184c8, mute: 0x12534b9, fixed: 0x1004ae5, bar9: 0x12409e5, bar10: 0x12409e3 }, micro: { 'm1.level': 0x1265fc8, 'm1.pan': 0x1265fc9, 'm1.send': 0x1265fca, 'm2.level': 0x1265fcc, 'm2.pan': 0x1265fcd, 'm2.send': 0x1265fce, rev: 0x1265fcf, echo: 0x1265fd0 } };
  const set = (k, key, v) => { const p = PAGES[k].params.find((q) => q.key === key), d = PAGES[k].init(); d[p.offset] = v; put(1, T.messagesOf(k, p.wire, d), 2e5); return p; };
  for (const [k, l] of Object.entries(at)) for (const [key, a] of Object.entries(l)) { const p = PAGES[k].params.find((q) => q.key === key), c = choices(p); for (const v of [c.at(-1), c[1]]) { unit(); set(k, key, v); assert.equal(m.r8(a), v, `${k} ${key} = ${v}`); } }
  for (let i = 0; i < 9; i++) { unit(); set('master', `bar${i}`, 100); assert.equal(m.r8(0x12409cc + i), 96, 'drawbars count in steps of 8'); }
  for (const v of [0, 1, 8, 16]) { unit(); set('effects', 'rev.level', v); assert.equal(m.r8(0x1252e51), Math.max(0, 8 * v - 1), 'the reverb level counts in 16 steps'); }
  unit(); set('master', 'transpose', 88); assert.equal(m.r8(0x12184c7), 24); set('master', 'transpose', 40); assert.equal(m.r8(0x12184c7), 232);
});

test('settings of single notes: all six on a GM part with a groove, none with a drum set, only the fine tuning on part 10, none on the keyboard', opt, () => {
  const P = PAGES.drums, O = 0x125bd1c, TABLE = { 0x18: 0x9f, 0x19: 0x11f, 0x1a: 0x19f, 0x1c: 0x21f, 0x1d: 0x29f, 0x1e: 0x31f }, cell = (part, msb, n) => O + part * 0x43e + TABLE[msb] + n;
  const g = PAGES.gm, withBank = (bank) => { const x = g.init(); x[g.at(3, 'bank')] = bank; return T.messagesOf('gm', g.params.find((p) => p.key === 'p3.bank').wire, x); }, d = chance('drums'); d[P.at.channel] = 4;
  unit(); put(1, withBank(T.GROOVE), 1e6); put(1, T.allOf('drums', d), 3e4); let n = 0; const bad = [];
  for (const w of P.wires) { const x = /^d(\d+):(\d+)$/.exec(w.key); if (!x) continue; n++; const has = m.r8(cell(3, Number(x[1]), Number(x[2]))); if (has !== d[w.at[0]]) bad.push(`${w.key} ${d[w.at[0]]} ${has}`); }
  assert.deepEqual(bad.slice(0, 5), []); assert.equal(n, 768);
  const one = (ch, msb) => [[0xb0 | ch, 99, msb], [0xb0 | ch, 98, 40], [0xb0 | ch, 6, 77]]; const none = unit().cpu.ram.slice(O, O + 16 * 0x43e); put(1, withBank(T.DRUMS), 1e6); put(1, one(3, 0x1a)); assert.equal(m.r8(cell(3, 0x1a, 40)), 255, 'a drum set');
  unit(); put(1, [0x18, 0x19, 0x1a, 0x1c, 0x1d, 0x1e].flatMap((x) => one(9, x))); assert.equal(m.r8(0x12593ab), 77, 'fine tuning of part 10');
  unit(); put(2, [0x18, 0x1a, 0x1c].flatMap((x) => one(9, x))); assert.ok(T.same(m.cpu.ram.slice(O, O + 16 * 0x43e), none), 'the keyboard drums leave the map');
});

test('buttons and foot switches arrive; the keyboard input filters the buttons; wrong messages are ignored', opt, () => {
  unit(); m.cpu.ram[0x124dfa4] &= ~0x10; m.cpu.ram[0x124ddf1] &= ~0x10; const awake = m.save(); let hits = []; // (the marks "loading" of the start: there is no disk here)
  m.cpu.breaks.set(0x8016e, () => { hits.push(`button ${m.cpu.r[7] >>> 0} ${m.cpu.r[8] >>> 0}`); }); const foot = new Map(Array.from({ length: 128 }, (_, i) => [m.r32(0x100449c + 4 * i), i])); for (const [a, i] of foot) m.cpu.breaks.set(a, () => { hits.push(`foot ${i} ${m.cpu.r[6] >>> 0}`); }); m.cpu.flushAll();
  const hear = (port, b) => { m.load(awake); hits = []; m.midi(port, [...b], 1e5); return hits[0]; };
  try {
    for (const [, l] of T.BUTTONS) for (const [n] of l) assert.equal(hear(1, T.button(n, true)), `button ${n} 1`); assert.equal(hear(1, T.button(0x67, false)), 'button 103 0'); for (const [, l] of T.FEET) for (const [n] of l) assert.equal(hear(1, T.foot(n, true)), `foot ${n} 1`);
    assert.equal(hear(2, T.button(0x67, true)), undefined); for (const h of [[0x41, 0x7c, 3], [0x26, 0x7e, 3]]) assert.equal(hear(1, [0xf0, ...h, 0x67, 127, 0xf7]), undefined);
  } finally { m.cpu.breaks.clear(); m.cpu.flushAll(); }
  const shift = () => m.r8(0x124cf68 + 20 * 3 + 2), good = T.sx(0x1a, 3, 70); unit(); put(1, [good]); assert.equal(shift(), 6);
  for (const b of [[0xf0, 0x41, 0x7b, 0x1a, 0, 3, 70, 0xf7], [0xf0, 0x26, 0x7a, 0x1a, 0, 3, 70, 0xf7], [0xf0, 0x26, 0x7b, 0x1a, 5, 3, 70, 0xf7], [0xf0, 0x26, 0x7b, 0x1a, 0, 3, 0xf7]]) { unit(); put(1, [b]); assert.equal(shift(), 0, Buffer.from(b).toString('hex')); }
});
