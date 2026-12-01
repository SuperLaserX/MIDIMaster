// Korg microKorg (korg-microkorg.js, the shared korg-ms2000-translate.js). The firmware image, the Korg USA bank
// and the MS2000 backup (re/, not in git) are used when present; the emulator checks run the microKorg OS 1.03.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { sysexMessages } from '../js/core/midi/smf.js';
import def, * as MK from '../js/devices/defs/korg-microkorg.js';
import ms2000, * as MS from '../js/devices/defs/korg-ms2000.js';

const FLASH = 're/microkorg/fw/flash.bin';
const BANK = 're/microkorg/bank/x/microKORG_KorgUSA_Bank/microKORG_KorgUSA_Bank/SysEx/microKORG_KorgUSA.syx';
const MS_BACKUP = 're/ms2000/backup/2026-12-01/all.syx';
const RULES = 're/microkorg/work/load_rules.json';
const INIT = 're/microkorg/work/init_program.json';
const TEXTS = 're/microkorg/work/panel_texts.json';
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const syx = (f) => sysexMessages(new Uint8Array(readFileSync(f)));
const P = MK.PROGRAM_SIZE;

test('microKorg: identity 11h is the microKorg, not an MS2000; the MS2000 messages it takes', () => {
  const id = Uint8Array.from([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x58, 0x00, 0x11, 0x00, 0x03, 0x01, 0x01, 0x00, 0xf7]);
  assert.equal(def.describeIdentity(id), 'Korg microKorg (OS 1.03)');
  assert.ok(def.identity(id));
  assert.equal(ms2000.describeIdentity(id), null);
  assert.equal(ms2000.identity(id), false);
  const ms = Uint8Array.from(id); ms[8] = 0x08;
  assert.equal(ms2000.describeIdentity(ms), 'Korg MS2000R');
  assert.equal(def.identity(ms), false);
  assert.deepEqual(MK.msg.programRequest(ctx), [0xf0, 0x42, 0x30, 0x58, 0x10, 0xf7]);
  assert.ok(def.recognise(Uint8Array.from(MK.msg.program(ctx, MK.initProgram()))));
  assert.ok(!def.recognise(Uint8Array.from(MS.msg.param(ctx, 0x55, 3))), 'no parameter change on the microKorg');
  assert.ok(def.isRequest(Uint8Array.from(MK.msg.allDataRequest(ctx))));
});

test('microKorg: the program parameters cover the 254 bytes of each layout, one owner per bit', () => {
  const PR = MK.PROGRAM;
  assert.equal(new Set(PR.map((p) => p.key)).size, PR.length, 'one key each');
  for (const [mode, kinds] of [[0, (p) => p.section === 'common' || p.timbre === 0], [2, (p) => p.section === 'common' || p.timbre !== undefined], [3, (p) => p.section === 'common' || p.vocoder]]) {
    const bits = new Map();
    for (const p of PR.filter(kinds)) {
      const size = p.size || 1;
      const width = p.bits || size * 8;
      const shift = p.shift || 0;
      // the vocoder bands write two channel bytes (CH [2n] = [2n + 1])
      const offs = p.vocBand !== undefined ? [p.offset, p.offset + 1] : Array.from({ length: size }, (_, i) => p.offset + i);
      for (const o of offs) for (let b = shift; b < shift + Math.min(width, 8); b++) {
        const k = `${o}.${b}`;
        assert.ok(!bits.has(k) || ['c10', 'cLayer'].includes(p.key), `bit ${k} of mode ${mode}: ${bits.get(k)} and ${p.key}`);
        bits.set(k, p.key);
      }
    }
    // left out: the name (0-11, Rename), bytes the MIDI implementation calls dummy / not use (12-13, 14 b3-7,
    // 16 b0-3 b6-7, 18, 19 b4-6, 32 b1, timbre +11, +12 b2-3 b6-7, +15 b7, +27 b1-5 b7, +38 / +41 b2-3 b6-7,
    // +40 / +43 b5-6, +52-107, vocoder +11, +12 b1-7, +13, +29 b1-7, 180-253: the vocoder data runs to 179, the
    // E.F. hold levels at 116-179 as the OS reads them)
    const used = new Set([...bits.keys()].map((k) => Number(k.split('.')[0])));
    const layoutEnd = mode === 3 ? 180 : mode === 2 ? 254 : 146;
    const dummy = (o) => o < 14 || o === 18 || (mode !== 3 && [38, 146].some((b) => o === b + 11 || (o >= b + 52 && o < b + 108))) || (mode === 3 && (o === 49 || o === 51));
    for (let o = 0; o < layoutEnd; o++) if (!dummy(o)) assert.ok(used.has(o), `mode ${mode}: byte ${o} has a parameter`);
  }
});

test('microKorg: INIT, the factory vocoder data and the global are within the parameter ranges', () => {
  const d = MK.initProgram();
  assert.equal(d.length, P);
  assert.equal(MK._test.nameOf(d), '', 'INIT PROGRAM has a blank name');
  assert.deepEqual(Array.from(MK._test.unitLoad(Uint8Array.from(d))), Array.from(d), 'INIT PROGRAM is what the edit buffer holds');
  if (existsSync(INIT)) {
    const os = JSON.parse(readFileSync(INIT, 'utf8'));
    for (const r of os) assert.deepEqual(Array.from(MK.initProgram(r.mode === 3)), r.program, `INIT PROGRAM of the OS 1.03 (from voice mode ${r.mode})`);
  }
  for (const p of MK.PROGRAM.filter((x) => x.section === 'common' || x.timbre !== undefined)) {
    const v = readParam(d, p); const { min, max } = paramRange(p);
    assert.ok(v >= min && v <= max, `${p.key} ${v}`);
  }
  const g = MK.initGlobal();
  for (const p of MK.GLOBAL) { const v = readParam(g, p); const { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${p.key} ${v}`); }
  assert.equal(formatParam(MK.GLOBAL.find((p) => p.key === 'gVel'), 0), 'CrV');
  const v = Uint8Array.from(d);
  writeParam(v, MK.PROGRAM.find((p) => p.key === 'c10'), 1);
  assert.equal((v[16] >> 4) & 3, 3);
  for (const p of MK.PROGRAM.filter((x) => x.vocoder)) { const x = readParam(v, p); const { min, max } = paramRange(p); assert.ok(x >= min && x <= max, `${p.key} ${x}`); }
  assert.ok(v.subarray(180).every((x) => x === 0), 'the unused bytes after the vocoder zero');
  writeParam(v, MK.PROGRAM.find((p) => p.key === 'c10'), 0);
  assert.deepEqual(Array.from(v.subarray(38)), Array.from(d.subarray(38)), 'the timbres come back');
});

test('microKorg: slots are the 8 genre banks with sides A and b; a band writes both channels', () => {
  assert.equal(prog.slots.banks.length, 8);
  assert.equal(prog.slots.banks[7][1], '8 VOCODER');
  assert.equal(prog.slots.slotLabel(0, 0), 'A.11');
  assert.equal(prog.slots.slotLabel(7, 7), 'A.88');
  assert.equal(prog.slots.slotLabel(0, 8), 'b.11');
  assert.equal(prog.slots.slotLabel(7, 15), 'b.88');
  assert.deepEqual(prog.slots.recall(2, 9, ctx), [[0xc0, 64 + 16 + 1]]);
  const st = prog.slots.store(7, 15, ctx, MK.initProgram());
  assert.deepEqual(st[1], [0xf0, 0x42, 0x30, 0x58, 0x11, 0x00, 127, 0xf7]);
  const d = MK.initProgram();
  writeParam(d, MK.PROGRAM.find((p) => p.key === 'c10'), 1);
  writeParam(d, MK.PROGRAM.find((p) => p.key === 'v52'), 99);
  writeParam(d, MK.PROGRAM.find((p) => p.key === 'v62'), -20);
  assert.deepEqual([d[38 + 48], d[38 + 49], d[38 + 64], d[38 + 65]], [99, 99, 44, 44]);
  // each change is the whole program into the edit buffer, one send key for all
  const p = MK.PROGRAM.find((x) => x.key === 't1_15');
  assert.deepEqual(prog.sendParam(p, 10, d, ctx), MK.msg.program(ctx, d));
  assert.ok(MK.PROGRAM.every((x) => x.sendKey === 'program'));
});

test('microKorg: simulator: dumps, writes, Memory Protect, program changes; no answer to the MS2000-only messages', () => {
  const sim = def.simulate();
  const one = (m) => sim.handle(Uint8Array.from(m)).map((r) => r[4]);
  assert.deepEqual(one(MK.msg.program(ctx, MK.initProgram())), [0x23]);
  assert.deepEqual(one(MK.msg.writeProgram(ctx, 5)), [0x21]);
  assert.deepEqual(Array.from(sim.programs[5]), Array.from(MK.initProgram()));
  assert.deepEqual(one(MS.msg.param(ctx, 0x15, 3)), []);
  assert.deepEqual(one(MS.msg.mode(ctx, 1)), []);
  sim.glob[5] |= 1;
  assert.deepEqual(one(MK.msg.writeProgram(ctx, 5)), [0x22]);
  assert.deepEqual(one(MK.msg.global(ctx, sim.glob)), [0x24]);
  sim.glob[5] &= 0xfe;
  sim.handle(Uint8Array.from([0xc0, 70]));
  assert.equal(MK._test.nameOf(sim.state.edit), 'Program b.17');
});

test('microKorg: Branch Library items, send-back hooks and the Head Library choice between microKorg and MS2000', () => {
  const sim = def.simulate();
  const all = sim.handle(Uint8Array.from(MK.msg.allDataRequest(ctx)))[0];
  const cur = sim.handle(Uint8Array.from(MK.msg.programRequest(ctx)))[0];
  const items = def.libraryItems([Uint8Array.from(cur), Uint8Array.from(all)], ctx);
  assert.equal(items.length, 130);
  assert.equal(items[0].label, 'Program A.11');
  assert.equal(items[127].label, 'Program b.88');
  assert.equal(items[129].label, 'Program (edit buffer)');
  const out = [Uint8Array.from(cur), Uint8Array.from(all)].flatMap((m) => def.rewriteOnSend(m, ctx) ?? [m]);
  // a whole 50 goes as it is (kept byte for byte), the dump's edit buffer again after it (the 50 reloads the current program)
  assert.deepEqual(out.map((m) => m[4]), [0x40, 0x50, 0x40]);
  assert.equal(out[2], out[0]);
  assert.equal(def.skipOnSend(Uint8Array.from(MS.msg.param(ctx, 0x15, 3))), 'MS2000 messages the microKorg ignores (parameter and mode changes)');
  assert.ok(def.awaitOnSend(Uint8Array.from(MK.msg.writeProgram(ctx, 1))).ok(Uint8Array.from([0xf0, 0x42, 0x30, 0x58, 0x21, 0xf7])));
  // programs tell the two apart: the microKorg arpeggio steps and octave bytes, the MS2000 motion sequences
  const mkProg = MK.initProgram();
  assert.equal(MK.programKind(mkProg), 2);
  assert.equal(MK.programKind(MS.initProgram()), 0);
  if (existsSync(BANK)) assert.equal(def.prefer(syx(BANK)), 2, 'the Korg USA microKorg bank');
  if (existsSync(MS_BACKUP)) assert.equal(def.prefer(syx(MS_BACKUP)), 0, 'an MS2000R dump');
  if (existsSync(FLASH)) {
    const f = readFileSync(FLASH);
    const pre = Uint8Array.from(f.subarray(0xb0000, 0xb0000 + 128 * P));
    assert.equal(def.prefer([Uint8Array.from([0xf0, 0x42, 0x30, 0x58, 0x4c, ...MK.pack(pre), 0xf7])]), 2, 'the factory programs');
  }
});

test('microKorg: translator: same family exact, the vocoder bands, an MS2000 Split program as Layer', () => {
  const d = MK.initProgram();
  d[14] = 3; d[15] = 0x5a; d[37] = 0xfe;
  const c = prog.toCommon(d);
  assert.equal(c.extra.family, 'korg-microkorg');
  assert.deepEqual(Array.from(prog.fromCommon(c, null).data), Array.from(d));
  // an MS2000 program (another family): Split becomes Layer, the timbres come across
  const ms = MS.initProgram();
  ms[16] = (ms[16] & 0xcf) | 0x10;
  const mc = MS.default.objects[0].toCommon(ms);
  assert.equal(mc.keyMode, 'split');
  const r = prog.fromCommon(mc, null);
  assert.equal((r.data[16] >> 4) & 3, 2, 'Layer');
  assert.ok(r.report.approximated.some((x) => /Layer/.test(x)));
  // a vocoder program: 16 MS2000 bands into 8 microKorg bands (neighbours averaged), both channels of each
  const msVoc = MS.initProgram();
  MS.default.objects[0].params.find((p) => p.key === 'c10').set(msVoc, 3);
  for (let i = 0; i < 16; i++) msVoc[38 + 46 + i] = i * 8;
  const vc = MS.default.objects[0].toCommon(msVoc);
  delete vc.extra;
  const v = prog.fromCommon(vc, null).data;
  assert.equal((v[16] >> 4) & 3, 3);
  for (let i = 0; i < 8; i++) { assert.equal(v[38 + 46 + i * 2], v[38 + 47 + i * 2]); assert.ok(Math.abs(v[38 + 46 + i * 2] - (i * 16 + 4)) <= 1, `band ${i}: ${v[38 + 46 + i * 2]}`); }
  assert.ok(v.subarray(180).every((x) => x === 0));
});

test('microKorg: unitLoad does what the OS 1.03 did to every byte it rewrote (recorded load rules)', { skip: !existsSync(RULES) && 'no recorded rules (tools/korg/microkorg_rules.mjs)' }, () => {
  const rules = JSON.parse(readFileSync(RULES, 'utf8'));
  const f = readFileSync(FLASH);
  let n = 0;
  for (const [mode, { base, rules: byOffset }] of Object.entries(rules.bytes)) {
    const b = Uint8Array.from(f.subarray(0xa0400 + base * P, 0xa0400 + (base + 1) * P));
    for (const [o, cases] of Object.entries(byOffset)) for (const { v, changed } of cases) {
      const d = Uint8Array.from(b); d[o] = v;
      const want = Uint8Array.from(d); for (const [i, , got] of changed) want[i] = got;
      assert.deepEqual(Array.from(MK._test.unitLoad(d)), Array.from(want), `mode ${mode} byte ${o} = ${v}`);
      n++;
    }
  }
  assert.ok(n > 0);
  // byte 16 (voice mode, bits 6-7) and the Layer voice sharing from the two Assign modes
  const first = (mode) => { for (let i = 0; i < 128; i++) { const b = Uint8Array.from(f.subarray(0xa0400 + i * P, 0xa0400 + (i + 1) * P)); if (((b[16] >> 4) & 3) === mode) return b; } return null; };
  for (const { mode, v, got16 } of rules.byte16) { const d = first(mode); d[16] = v; assert.equal(MK._test.unitLoad(d)[16], got16, `mode ${mode} byte 16 = ${v}`); }
  for (const { a1, a2, tv, got } of rules.timbreVoice) {
    const d = first(2); d[16] = (d[16] & 0x3f) | (tv << 6); d[39] = (d[39] & 0x3f) | (a1 << 6); d[147] = (d[147] & 0x3f) | (a2 << 6);
    assert.equal(MK._test.unitLoad(d)[16] >> 6, got, `Assign ${a1} / ${a2}`);
  }
});

test('microKorg OS 1.03 in the emulator: the editor messages (quick plan)', { skip: !existsSync(FLASH) && 'no firmware image (re/microkorg/fw)', timeout: 600000 }, async () => {
  const { runChecks } = await import('../tools/korg/microkorg_check.mjs');
  const res = runChecks({ quick: true, only: ['identity', 'requests', 'read', 'voiceModes', 'store', 'play', 'completeDump'] });
  for (const [name, r] of Object.entries(res)) assert.ok(r.ok, `${name}: ${JSON.stringify(r).slice(0, 600)}`);
});

// What the microKorg display shows for every value of every parameter a knob edits (tools/korg/microkorg_panel.mjs
// map + texts in the emulated OS 1.03: re/microkorg/work/panel_texts.json): the editor shows the same characters
// without the blank cells (a note length keeps its blank: 1. 8 is 1/8) and without the last point the CONTROL
// CHANGE page lights when another control has the same number.
const NOTES = [MK.LISTS.delayNote, MK.LISTS.lfoNote, MK.LISTS.arpRes];
// (the OS glyph & is a minus and a 1 in one cell: Swing -100 shows as &00)
const shown = (t, p) => (NOTES.includes(p.options) ? t.trimStart() : t.replace(/ /g, '').replace('&', '-1').replace(/^(C\.\d\d)\.$/, '$1'));
// no display text: keys with LEDs (OCTAVE SHIFT, ARPEGGIATOR ON/OFF, the arpeggio steps on the program keys), the
// E.F. hold levels (written by the vocoder), the bytes the microKorg sets itself or has no control for
const NO_TEXT = /^(cOct|c1b|cStep\d|c12|v7[0-9a-f])$/;
test('microKorg OS 1.03: the editor shows every value as the microKorg display does', { skip: !existsSync(TEXTS) && 'no panel texts (tools/korg/microkorg_panel.mjs)' }, () => {
  const all = JSON.parse(readFileSync(TEXTS, 'utf8'));
  let n = 0;
  for (const p of [...MK.PROGRAM, ...MK.GLOBAL]) {
    const r = all.texts[p.key];
    if (NO_TEXT.test(p.key) || (!r && p.readOnly)) continue;
    assert.ok(r, `${p.key} ${p.label}: a knob shows it`);
    const { min, max } = paramRange({ ...p, readOnly: false });
    const values = p.options ? p.options.map((o) => o[0]) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
    for (const v of values) {
      const t = r.values[v];
      assert.equal(typeof t, 'string', `${p.key} ${p.label} = ${v}: one text (${JSON.stringify(t)})`);
      assert.equal(formatParam(p, v), shown(t, p), `${p.key} ${p.label} = ${v} (${r.name} knob ${r.knob})`);
      n++;
    }
  }
  assert.ok(n > 15000, `${n} values compared`);
});

// A program write (11) clamps the unused MS2000 motion step bytes of a synth program to their lane knob range
// (tools/korg/microkorg_write_rules.mjs: random programs written in the emulated OS 1.03, the flash compared).
const WRITES = 're/microkorg/work/write_rules.json';
test('microKorg: unitWrite does what the OS 1.03 did to each program it wrote (recorded writes)', { skip: !existsSync(WRITES) && 'no recorded writes (tools/korg/microkorg_write_rules.mjs)' }, () => {
  const { cases } = JSON.parse(readFileSync(WRITES, 'utf8'));
  for (const c of cases) {
    assert.deepEqual(c.answer, [0x21], 'write completed');
    assert.equal(Buffer.from(MK._test.unitWrite(Uint8Array.from(Buffer.from(c.edit, 'hex')))).toString('hex'), c.flash, `voice mode ${c.mode}`);
  }
  assert.ok(cases.some((c) => c.edit !== c.flash) && cases.filter((c) => c.mode === 3).every((c) => c.edit === c.flash));
});

// The bytes the MIDI implementation calls dummy / not used change nothing in the OS 1.03 (tools/korg/microkorg_unused.mjs:
// two runs differing only in them, the whole RAM compared after loading, notes, the arpeggiator, knobs, a write).
const UNUSED = 're/microkorg/work/unused.json';
test('microKorg OS 1.03: the dummy program and global bytes are never used', { skip: !existsSync(UNUSED) && 'no recorded runs (tools/korg/microkorg_unused.mjs)' }, () => {
  const { runs, dummies } = JSON.parse(readFileSync(UNUSED, 'utf8'));
  for (const [kind, list] of Object.entries(runs)) for (const r of list) assert.equal(r.differences, 0, `${kind} ${r.label}: ${r.first.join(' ')}`);
  assert.deepEqual(Object.keys(runs).sort(), ['0', '2', '3', 'global']);
  // the vocoder data runs to 179 (the E.F. hold levels at 116-179 are read by the OS): only 180-253 are spare
  assert.ok(dummies[3].includes(180) && !dummies[3].includes(179));
  const held = MK.PROGRAM.filter((p) => p.vocoder && p.size === 4).map((p) => p.offset);
  assert.deepEqual([Math.min(...held), Math.max(...held) + 3], [116, 179]);
});
