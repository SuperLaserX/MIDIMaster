// Korg MS2000 / MS2000R (korg-ms2000.js, korg-ms2000-translate.js). The unit backup and the live sweep
// (re/ms2000, not in git) are used when present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { sysexMessages } from '../js/core/midi/smf.js';
import def, * as MS from '../js/devices/defs/korg-ms2000.js';

const BACKUP = 're/ms2000/backup/2026-12-01';
const SWEEP = 're/ms2000/live/result_sweep.json';
const UNISON = 're/ms2000/live/result_unison.json';
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const syx = (f) => sysexMessages(new Uint8Array(readFileSync(f)));

test('MS2000: packing, messages and the 14-bit signed parameter change', () => {
  const d = Uint8Array.from({ length: 254 }, (_, i) => (i * 53) & 0xff);
  const p = MS.pack(d);
  assert.equal(p.length, 291, '254 bytes = 7 x 36 + 2 -> 8 x 36 + 3 (NOTE 1)');
  assert.deepEqual(Array.from(MS.unpack(p)), Array.from(d));
  assert.deepEqual(MS.msg.programRequest(ctx), [0xf0, 0x42, 0x30, 0x58, 0x10, 0xf7]);
  assert.deepEqual(MS.msg.writeProgram(ctx, 127), [0xf0, 0x42, 0x30, 0x58, 0x11, 0x00, 0x7f, 0xf7]);
  assert.deepEqual(MS.msg.mode(ctx, 1), [0xf0, 0x42, 0x30, 0x58, 0x4e, 0x01, 0x00, 0xf7]);
  assert.deepEqual(MS.msg.param(ctx, 0x0d0 + 0x15, -1), [0xf0, 0x42, 0x30, 0x58, 0x41, 0x65, 0x01, 0x7f, 0x7f, 0xf7]);
  assert.deepEqual(MS.msg.param(ctx, 0x01f, 300), [0xf0, 0x42, 0x30, 0x58, 0x41, 0x1f, 0x00, 0x2c, 0x02, 0xf7]);
});

test('MS2000: the program parameters cover the 254 bytes as the MIDI implementation lays them out', () => {
  const P = MS.PROGRAM;
  assert.ok(P.every((p) => p.id !== undefined), 'every parameter has its 41 ID (bytes 12-13 are not parameters: the OS never shows or uses them)');
  assert.equal(new Set(P.map((p) => p.id)).size, P.length, 'one parameter ID each');
  assert.equal(new Set(P.map((p) => p.key)).size, P.length);
  // every bit a synth program uses belongs to one parameter of its layout (common + two timbres)
  const owner = (list) => {
    const bits = new Map();
    for (const p of list) {
      const size = p.size || 1;
      const nb = p.bits || size * 8;
      for (let b = 0; b < nb; b++) {
        const bitNo = (p.shift || 0) + b;
        const key = `${p.offset + size - 1 - (bitNo >> 3)}.${bitNo & 7}`;
        assert.ok(!bits.has(key), `${p.key} overlaps ${bits.get(key)} at ${key}`);
        bits.set(key, p.key);
      }
    }
    return bits;
  };
  const synth = owner(P.filter((p) => !p.vocoder));
  const voc = owner(P.filter((p) => p.timbre === undefined));
  assert.ok(synth.size > 1200 && voc.size > 500);
  for (const p of P) {
    const r = paramRange(p.dynamic ? { ...p, ...p.dynamic(MS.initProgram()) } : p);
    assert.ok(r.min <= r.max, p.key);
  }
});

test('MS2000: INIT Program (factory H16) reads within every range', () => {
  const d = MS.initProgram();
  assert.equal(prog.name(d), 'INIT Program');
  for (const p of MS.PROGRAM) {
    const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
    if (q.hidden) continue;
    const v = readParam(d, q);
    const r = paramRange(q);
    assert.ok(v >= r.min && v <= r.max, `${p.key} ${p.label} = ${v}`);
    assert.ok(typeof formatParam(q, v) === 'string');
  }
});

test('MS2000: the voice mode decides which layout is shown', () => {
  const d = MS.initProgram();
  const shown = (key) => !MS.PROGRAM.find((p) => p.key === key).dynamic(d).hidden;
  assert.ok(shown('t1_15') && !shown('t2_15') && !shown('v21'));
  d[16] = (d[16] & 0xcf) | (2 << 4); // Dual
  assert.ok(shown('t1_15') && shown('t2_15') && !shown('v21'));
  d[16] = (d[16] & 0xcf) | (3 << 4); // Vocoder
  assert.ok(!shown('t1_15') && !shown('t2_15') && shown('v21'));
  // motion sequence steps follow the lane knob (NOTE 9)
  const step = MS.PROGRAM.find((p) => p.key === 't1_48');
  d[16] &= 0xcf;
  d[38 + 54] = 1; // Pitch
  assert.deepEqual([step.dynamic(d).min, step.dynamic(d).max], [-24, 24]);
  d[38 + 54] = 2; // Step Length
  assert.deepEqual([step.dynamic(d).min, step.dynamic(d).max], [-6, 6]);
});

test('MS2000: simulator: parameter changes need LCD Edit mode, Store writes the edit buffer', () => {
  const sim = def.simulate();
  const reply = (m) => sim.handle(Uint8Array.from(m))[0][4];
  const cutoff = MS.PROGRAM.find((p) => p.key === 't1_15');
  assert.equal(reply(MS.msg.param(ctx, cutoff.id, 99)), 0x24, 'refused in Program Play');
  MS._test.unit.mode = null;
  const out = prog.sendParam(cutoff, 99, null, ctx);
  assert.deepEqual(out[0], MS.msg.mode(ctx, 1), 'the editor switches to LCD Edit first');
  for (const m of out) sim.handle(Uint8Array.from(m));
  assert.equal(sim.state.edit[38 + 20], 99);
  assert.equal(prog.sendParam(cutoff, 98, null, ctx).length, 1, 'once in LCD Edit, only the change');
  const d = MS.initProgram();
  d[0] = 0x58;
  for (const m of prog.slots.store(0, 5, ctx, d)) assert.ok([0x23, 0x21].includes(reply(m)));
  assert.deepEqual(Array.from(sim.programs[5]), Array.from(d));
  assert.equal(MS.slotLabel(0, 0), 'A01');
  assert.equal(MS.slotLabel(0, 127), 'H16');
});

test('MS2000: Voice Mode across Vocoder swaps the sound bytes like the unit and goes as the whole program', () => {
  const vm = MS.PROGRAM.find((p) => p.key === 'c10');
  MS._test.keep.synth = null; MS._test.keep.voc = null;
  const d = MS.initProgram();
  d[38 + 20] = 33; // timbre 1 cutoff
  const t = d.slice(38, 254);
  writeParam(d, vm, 3);
  assert.equal(readParam(d, vm), 3);
  assert.deepEqual(Array.from(d.slice(38, 116)), MS._test.VOC_INIT, 'first time: the factory H09 vocoder data');
  assert.ok(d.slice(116).every((x) => x === 0));
  assert.deepEqual(vm.send(3, ctx, d), MS.msg.program(ctx, d), 'sent whole');
  d[38 + 22] = 70; // vocoder cutoff
  writeParam(d, vm, 0);
  assert.deepEqual(Array.from(d.slice(38, 254)), Array.from(t), 'the timbres come back');
  writeParam(d, vm, 3);
  assert.equal(d[38 + 22], 70, 'the vocoder data with its last edit comes back');
  writeParam(d, vm, 0);
  writeParam(d, vm, 2);
  assert.deepEqual(vm.send(2, ctx, d).at(-1), MS.msg.param(ctx, 0x010, 2), 'Single to Dual: one parameter change');
});

test('MS2000: simulator: the unit keeps the block it leaves, refuses changes of the other layout', () => {
  const sim = def.simulate();
  const reply = (m) => sim.handle(Uint8Array.from(m))[0][4];
  const synth = MS.initProgram(); synth[38 + 20] = 11;
  const voc = MS.initProgram(); voc[16] = 0x70; voc.set(MS._test.VOC_INIT, 38); voc.fill(0, 116);
  reply(MS.msg.program(ctx, synth));
  reply(MS.msg.program(ctx, voc)); // leaves the synth timbres
  reply(MS.msg.mode(ctx, 1));
  assert.equal(reply(MS.msg.param(ctx, 0x40 + 0x15, 5)), 0x26, 'a timbre change on a vocoder program');
  assert.equal(reply(MS.msg.param(ctx, 0x160 + 0x6f, 63)), 0x23); // Ch 16 Pan
  reply(MS.msg.program(ctx, MS.initProgram())); // a synth program: the vocoder data (with the edit) is kept
  assert.equal(reply(MS.msg.param(ctx, 0x160 + 0x21, 5)), 0x26, 'a vocoder change on a synth program');
  assert.equal(reply(MS.msg.param(ctx, 0x010, 3)), 0x23);
  assert.equal(sim.state.edit[38 + 77], 127, 'the kept vocoder data, with its last edit');
  reply(MS.msg.param(ctx, 0x010, 0));
  assert.equal(sim.state.edit[38 + 20], 127, 'the timbres of the synth program before (INIT Program: cutoff 127)');
  const det = MS.PROGRAM.find((p) => p.key === 't1_2');
  const was = sim.state.edit[40];
  assert.equal(reply(MS.msg.param(ctx, det.id, 77)), 0x23);
  assert.equal(sim.state.edit[40], was, 'Unison Detune kept unless Assign is Unison');
});

test('MS2000: Branch Library items from an all programs dump store into their own numbers', () => {
  const sim = def.simulate();
  const all = sim.handle(Uint8Array.from(MS.msg.allProgramsRequest(ctx)))[0];
  const items = def.libraryItems([Uint8Array.from(all)], ctx).filter((x) => x.object === 'program');
  assert.equal(items.length, 128);
  assert.equal(items[17].name.trim(), 'Program B02');
  assert.deepEqual(Array.from(items[17].msgs.at(-1)), MS.msg.writeProgram(ctx, 17));
  assert.deepEqual(Array.from(prog.fromSyx([Uint8Array.from(all)])), Array.from(sim.programs[0]));
});

test('MS2000: translator: same family exact, timbre 1 through the shared model', () => {
  const d = MS.initProgram();
  const set = (key, v) => writeParam(d, MS.PROGRAM.find((p) => p.key === key), v);
  set('t1_9', 1); set('t1_a', 30); set('t1_15', 77); set('t1_16', 40); set('t1_14', 2); set('t1_17', -20); set('t1_d', 2);
  set('t1_32', 2); set('t1_33', 4); set('t1_34', 33); // LFO1 -> Cutoff
  const c = prog.toCommon(d);
  assert.equal(c.osc[0].wave, 'square');
  assert.equal(c.filter.type, 'bpf');
  assert.equal(c.extra.family, 'korg-ms2000');
  assert.deepEqual(Array.from(prog.fromCommon(c, MS.initProgram()).data), Array.from(d), 'same family: every byte');
  const r = prog.fromCommon({ ...c, extra: undefined }, MS.initProgram());
  const back = (key) => readParam(r.data, MS.PROGRAM.find((p) => p.key === key));
  assert.equal(back('t1_9'), 1);
  assert.equal(back('t1_15'), 77);
  assert.equal(back('t1_14'), 2);
  assert.equal(back('t1_17'), -20);
  assert.equal(back('t1_d'), 2);
  assert.deepEqual([back('t1_32'), back('t1_33'), back('t1_34')], [2, 4, 33]);
  assert.ok(r.report.mapped.length > 10);
});

test('MS2000: the unit backup: every program reads within the ranges, all data = programs + global', { skip: !existsSync(BACKUP) }, () => {
  const all = MS.unpack(syx(`${BACKUP}/all.syx`)[0].slice(5, -1));
  const progs = MS.unpack(syx(`${BACKUP}/programs.syx`)[0].slice(5, -1));
  const glob = MS.unpack(syx(`${BACKUP}/global.syx`)[0].slice(5, -1));
  assert.deepEqual(Array.from(all.slice(0, 32512)), Array.from(progs));
  assert.deepEqual(Array.from(all.slice(32512)), Array.from(glob));
  for (let i = 0; i < 128; i++) {
    const d = progs.slice(i * 254, (i + 1) * 254);
    for (const p of MS.PROGRAM) {
      const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
      if (q.hidden) continue;
      const v = readParam(d, q);
      const r = paramRange(q);
      assert.ok(v >= r.min && v <= r.max, `${MS.slotLabel(0, i)} ${p.key} ${p.label} = ${v}`);
    }
  }
});

test('MS2000: live sweep: every parameter change landed where the definition puts it', { skip: !existsSync(SWEEP) }, () => {
  for (const file of [SWEEP, UNISON].filter(existsSync)) {
    const r = JSON.parse(readFileSync(file, 'utf8'));
    const bad = r.steps.filter((s) => !s.record && !(s.got === s.expect && s.reply === 0x23));
    assert.equal(bad.length, 0, `${file}: ${bad.slice(0, 5).map((s) => `${s.key} ${s.label} = ${s.value}`).join('; ')}`);
    assert.ok(r.steps.every((s) => s.got), `${file}: every step read back`);
  }
});

// The MS2000 OS 1.05 itself (tools/korg/ms2000_machine.mjs: the OS image and flash dump in re/ms2000/fw, not in
// git) as the receiver of the editor's messages.
const OS_IMAGE = 're/ms2000/fw/os105/X811v105.sys';
test('MS2000 OS 1.05: a live edit refused after the panel left LCD Edit is sent again with the mode switch', { skip: !existsSync(OS_IMAGE) }, async () => {
  const { Ms2000Os } = await import('../tools/korg/ms2000_texts.mjs');
  const os = new Ms2000Os();
  const sent = [];
  MS._test.unit.mode = null;
  MS._test.unit.recent.clear();
  MS._test.unit.api = { send: (out) => sent.push(...out) };
  const deliver = (list) => {
    const replies = [];
    for (const m of list) replies.push(...os.send(Array.from(m), { settle: false }).replies);
    for (const r of replies) prog.receive(r, null, ctx);
    return replies.map((r) => r[4]);
  };
  const cutoff = MS.PROGRAM.find((p) => p.key === 't1_15');
  assert.deepEqual(deliver(prog.sendParam(cutoff, 77, null, ctx)), [0x23, 0x23], 'LCD Edit, then the change');
  os.mode(0); // the user leaves LCD Edit on the panel: the unit does not tell
  assert.deepEqual(deliver(prog.sendParam(cutoff, 33, null, ctx)), [0x24], 'refused in Program Play');
  assert.deepEqual(sent.map((m) => m[4]), [0x4e, 0x41], 'the definition sends LCD Edit and the change again');
  assert.deepEqual(deliver(sent.splice(0)), [0x23, 0x23]);
  assert.equal(readParam(os.program(), cutoff), 33, 'the edit buffer has the change');
  MS._test.unit.api = null;
});

// What the OS 1.05 shows for every value of every program parameter (tools/korg/ms2000_texts.mjs run + merge:
// re/ms2000/work/texts.json): the editor writes the same texts (without the LCD padding and leading zeros).
const TEXTS = 're/ms2000/work/texts.json';
test('MS2000 OS 1.05: the editor shows every program value as the MS2000 screen does', { skip: !existsSync(TEXTS) }, async () => {
  const { shownValue } = await import('../tools/korg/ms2000_texts.mjs');
  const all = JSON.parse(readFileSync(TEXTS, 'utf8'));
  // the ON/OFF keys of the panel have no page: the screen stays on the page before
  const KEYS = ['c1b', 'c1e', 't1_40', 't2_40'];
  let checked = 0;
  for (const p of MS.PROGRAM) {
    const r = all[p.key];
    assert.ok(r, `${p.key} swept`);
    for (const run of r.runs) {
      const vals = Object.entries(run.values).map(([v, x]) => [Number(v), x]).filter(([v, x]) => v >= run.min && v <= run.max && !x.crash);
      assert.ok(vals.every(([v, x]) => x.reply[0] === 0x23 && x.got === v), `${p.key}: every value taken (23) and stored where the definition reads it`);
      if (KEYS.includes(p.key)) { assert.ok(vals.every(([, x]) => /^Mode:/.test(x.text)), `${p.key} has no page`); continue; }
      // the parameter page: the label most values show (a page hidden in a context shows the page before)
      const label = (x) => x.text.split(':')[0].trim();
      const count = new Map();
      for (const [, x] of vals) count.set(label(x), (count.get(label(x)) || 0) + 1);
      const page = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const d = MS.initProgram();
      for (const [id, v] of run.ctx) { const q = MS._test.BY_ID.get(id); if (q && id !== 0x010) writeParam(d, q, v); }
      const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
      for (const [v, x] of vals) {
        if (label(x) !== page && !(p.patchSlot !== undefined)) continue;
        assert.equal(formatParam(q, v), shownValue(x.text, p), `${p.key} ${p.label} = ${v} (${JSON.stringify(run.ctx)})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 15000, `${checked} values compared`);
});

test('MS2000 OS 1.05: values beyond the range are stored as sent (no check); patch sources and destinations 8-15 crash it', { skip: !existsSync(TEXTS) }, () => {
  const all = JSON.parse(readFileSync(TEXTS, 'utf8'));
  const crashed = new Set();
  for (const p of MS.PROGRAM) {
    for (const run of all[p.key].runs) {
      for (const v of [run.min - 1, run.max + 1]) {
        const x = run.values[v];
        if (x.crash) crashed.add(p.key);
        else assert.equal(x.reply[0], 0x23, `${p.key} = ${v} acknowledged`);
      }
    }
  }
  assert.deepEqual([...crashed].sort(), MS.PROGRAM.filter((p) => p.patchSlot !== undefined && p.label !== 'Intensity').map((p) => p.key).sort());
});

// The GLOBAL pages as the OS draws them for every value of the byte they show (tools/korg/ms2000_global.mjs:
// re/ms2000/work/global_texts.json): the global object shows the same texts and every bit a page shows.
const GTEXTS = 're/ms2000/work/global_texts.json';
test('MS2000 OS 1.05: the global object shows every global value as the GLOBAL pages do', { skip: !existsSync(GTEXTS) }, async () => {
  const { shownValue } = await import('../tools/korg/ms2000_texts.mjs');
  const pages = JSON.parse(readFileSync(GTEXTS, 'utf8'));
  const G = MS.GLOBAL;
  const shown = new Map(); // offset -> bits some page shows
  let checked = 0;
  for (const e of pages) {
    for (const row of e.shown) {
      if (row.offset === null) continue;
      const lab = row.screen[1].split(':')[0].trim();
      const p = G.find((q) => q.offset === row.offset && q.label.replace(/\s/g, '') === lab.replace(/\s/g, ''));
      assert.ok(p, `a parameter for the page "${lab}" (byte ${row.offset})`);
      let bits = 0;
      for (let v = 0; v < 256; v++) for (let b = 0; b < 8; b++) if (row.texts[v][1] !== row.texts[v ^ (1 << b)][1]) bits |= 1 << b;
      shown.set(row.offset, (shown.get(row.offset) || 0) | bits);
      const d = new Uint8Array(200);
      for (let v = 0; v < 256; v++) {
        d[row.offset] = v;
        const x = readParam(d, p);
        const r = paramRange(p);
        if (x < r.min || x > r.max) continue;
        assert.equal(formatParam(p, x), shownValue(row.texts[v][1], p), `${p.label} byte ${v}`);
        checked++;
      }
    }
  }
  // the bits of every parameter are bits a page shows, and every shown bit belongs to a parameter
  const own = new Map();
  for (const p of G) { const m = ((1 << (p.bits || 8)) - 1) << (p.shift || 0); own.set(p.offset, (own.get(p.offset) || 0) | m); }
  for (const [o, b] of shown) assert.equal(own.get(o) & 0xff, b === 0xff || b === 0 ? own.get(o) & 0xff : b, `byte ${o}: bits shown ${b.toString(2)}`);
  for (const o of own.keys()) assert.ok(shown.has(o), `byte ${o} is shown by a page`);
  assert.deepEqual([...Array(200).keys()].filter((o) => !own.has(o)), [12, 13, 59], 'not shown: the dummy bytes');
  assert.ok(checked > 3000, `${checked} values compared`);
});

test('MS2000: global object: the unit backup reads within the ranges; init global = the backup', { skip: !existsSync(BACKUP) }, () => {
  const glob = MS.unpack(syx(`${BACKUP}/global.syx`)[0].slice(5, -1));
  const gobj = def.objects.find((o) => o.key === 'global');
  assert.deepEqual(Array.from(gobj.init()), Array.from(glob));
  for (const p of MS.GLOBAL) {
    const v = readParam(glob, p);
    const r = paramRange(p);
    assert.ok(v >= r.min && v <= r.max, `${p.label} = ${v}`);
  }
  assert.deepEqual(Array.from(gobj.fromSyx(syx(`${BACKUP}/all.syx`))), Array.from(glob), 'the global of an all data dump');
  assert.equal(new Set(MS.GLOBAL.map((p) => p.key)).size, MS.GLOBAL.length);
});

test('MS2000: MIDI channels page: every column names a parameter of each part; parts follow the voice mode', () => {
  const m = prog.multi;
  for (let i = 0; i < m.count; i++) {
    for (const col of m.columns) for (const label of col.params) assert.ok(prog.params.some((p) => p.section === m.section(i) && p.label === label), `${m.partLabel(i)}: ${label}`);
  }
  const d = MS.initProgram();
  const on = () => [0, 1, 2].map((i) => m.on(i, d));
  assert.deepEqual(on(), [true, false, false], 'Single');
  d[16] = (d[16] & 0xcf) | 0x20;
  assert.deepEqual(on(), [true, true, false], 'Dual');
  d[16] = (d[16] & 0xcf) | 0x30;
  assert.deepEqual(on(), [false, false, true], 'Vocoder');
});

test('MS2000: translator: Split / Dual timbre 2 as a layer, the vocoder program, both ways without extra', () => {
  const key = (k) => MS.PROGRAM.find((p) => p.key === k);
  const d = MS.initProgram();
  writeParam(d, key('c10'), 1); // Split
  writeParam(d, key('c11'), 60);
  writeParam(d, key('t2_15'), 22); writeParam(d, key('t2_9'), 4); writeParam(d, key('t2_0'), 0); writeParam(d, key('t1_15'), 99);
  const c = prog.toCommon(d);
  assert.equal(c.keyMode, 'split');
  assert.equal(c.splitPoint, 60);
  assert.equal(c.layers.length, 1);
  assert.equal(c.layers[0].osc[0].wave, 'rom:Vox Wave');
  assert.equal(c.layers[0].voice.mode, 'mono');
  const r = prog.fromCommon({ ...c, extra: undefined }, MS.initProgram());
  const back = (k) => readParam(r.data, key(k));
  assert.deepEqual([back('c10'), back('c11'), back('t2_15'), back('t2_9'), back('t2_0'), back('t1_15')], [1, 60, 22, 4, 0, 99]);
  // a vocoder program: the carrier, the bands
  const v = MS.initProgram();
  MS._test.keep.synth = null; MS._test.keep.voc = null;
  writeParam(v, key('c10'), 3);
  writeParam(v, key('v20'), 4); writeParam(v, key('v21'), -30); writeParam(v, key('v10'), 5); writeParam(v, key('v13'), 40); writeParam(v, key('v55'), 11); writeParam(v, key('v62'), -20);
  const cv = prog.toCommon(v);
  assert.equal(cv.vocoder.formantShift, -2);
  assert.equal(cv.osc[0].wave, 'rom:DWGS 41');
  assert.equal(cv.vocoder.bands.length, 16);
  const rv = prog.fromCommon({ ...cv, extra: undefined }, MS.initProgram());
  const vb = (k) => readParam(rv.data, key(k));
  assert.equal(vb('c10'), 3, 'a vocoder program from a synth base');
  assert.deepEqual([vb('v20'), vb('v21'), vb('v10'), vb('v13'), vb('v55'), vb('v62')], [4, -30, 5, 40, 11, -20]);
  assert.ok(rv.data.slice(116).every((x) => x === 0), 'bytes 116-253 zero as the MS2000 keeps them in Vocoder mode');
  // and back to a synth program from a vocoder base
  const rs = prog.fromCommon({ ...c, extra: undefined }, rv.data);
  assert.equal(readParam(rs.data, key('c10')), 1);
  assert.equal(readParam(rs.data, key('t2_15')), 22);
});

// ------------------------------------------------------------------ Branch Library send-back (stage 3)
// The MS2000R refuses the 37 KB 50 / 4C sent whole through its MIDI interface: the definition sends them as
// program writes (rewriteOnSend) and the page waits for each answer (awaitOnSend); a whole 50 / 4C reloads the
// current program into the edit buffer (the OS 1.05), so the edit buffer of a complete dump goes again at the end.
const joinMsgs = (list) => { const out = new Uint8Array(list.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of list) { out.set(m, o); o += m.length; } return out; };
const u8 = (m) => Uint8Array.from(m);

test('MS2000: send-back hooks: a whole 50 / 4C becomes program writes, the global and the edit buffer; answers waited for', async () => {
  const sim = def.simulate();
  const cur = u8(sim.handle(u8(MS.msg.programRequest(ctx)))[0]);
  const all = u8(sim.handle(u8(MS.msg.allDataRequest(ctx)))[0]);
  const bank = u8(sim.handle(u8(MS.msg.allProgramsRequest(ctx)))[0]);
  const R = (list) => list.flatMap((m) => (def.rewriteOnSend(m, ctx) || [m]).map((x) => u8(x)));
  const items = def.libraryItems([cur, all], ctx);
  assert.equal(items.length, 130, '128 programs, the global, the edit buffer: no item sends the whole 50');
  assert.ok(items.every((it) => it.msgs.every((m) => m[4] !== 0x50)));
  assert.equal(items.at(-1).label, 'Program (edit buffer)', 'the edit buffer last: a selection ends with it');
  const out = R([cur, all]);
  assert.equal(out.length, 1 + 128 * 2 + 1 + 1);
  assert.deepEqual(out.slice(1, 257).map((x) => Array.from(x)), items.filter((x) => x.key.startsWith('ap:')).flatMap((x) => x.msgs).map((x) => Array.from(x)), 'each program as its item: 40, then 11 00 pp');
  assert.deepEqual(Array.from(out[257]), Array.from(items.find((x) => x.key === 'ag').msgs[0]), 'the global (51)');
  assert.deepEqual(Array.from(out[258]), Array.from(cur), 'the edit buffer of the dump again at the end');
  await null; // one send = one pass: the state is gone after it
  assert.equal(R([bank]).length, 256, 'a bank alone: the 128 writes, no edit buffer');
  await null;
  const two = items.filter((x) => x.key === 'ap:2' || x.key === 'ap:3').flatMap((x) => x.msgs);
  assert.equal(R([...two, bank]).length, 4 + 256, 'the 40 of a program item is for its write, not an edit buffer');
  await null;
  const on5 = u8(cur); on5[2] = 0x35;
  assert.equal(R([on5])[0][2], 0x30, 'a dump taken on another global channel goes on the unit channel');
  assert.deepEqual(R([u8(MS.msg.param(ctx, 0x55, 9))]).map((m) => m[4]), [0x4e, 0x41], 'a parameter change after LCD Edit');
  await null;
  // left out: answers, requests, incomplete dumps
  assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x58, 0x21, 0xf7])), /answers/);
  assert.match(def.skipOnSend(u8(MS.msg.allDataRequest(ctx))), /requests/);
  assert.match(def.skipOnSend(u8([...all.slice(0, 1000), 0xf7])), /incomplete/);
  assert.equal(def.skipOnSend(cur), null);
  assert.equal(def.rewriteOnSend(u8([...all.slice(0, 1000), 0xf7]), ctx), null, 'an incomplete 50 is not split (and left out)');
  // waits: 21 / 22 after a write, 23 / 24 after a dump
  const A = (f) => u8([0xf0, 0x42, 0x30, 0x58, f, 0xf7]);
  const w = def.awaitOnSend(u8(MS.msg.writeProgram(ctx, 3)));
  assert.ok(w.answer(A(0x21)) && w.answer(A(0x22)) && !w.answer(A(0x23)));
  assert.ok(w.ok(A(0x21)) && !w.ok(A(0x22)));
  for (const m of [cur, all, bank, u8(MS.msg.global(ctx, MS.initGlobal()))]) {
    const x = def.awaitOnSend(m);
    assert.ok(x.answer(A(0x23)) && x.answer(A(0x24)) && !x.answer(A(0x21)) && x.ok(A(0x23)) && !x.ok(A(0x24)));
  }
  assert.ok(def.awaitOnSend(all).timeout > 37392 / 3.125, 'a whole 50 is answered after its time on the wire');
  assert.equal(def.awaitOnSend(u8(MS.msg.programRequest(ctx))), null);
});

/** A transport to the definition's simulator that answers at once (the page and client as in the app). */
async function simPage(sim) {
  const { Emitter } = await import('../js/core/emitter.js');
  const { DeviceClient } = await import('../js/core/midi/device-client.js');
  const { libraryPage } = await import('../tools/korg/ms2000_sendback.mjs');
  const t = new Emitter();
  t.log = [];
  t.send = (bytes) => { const r = sim.handle(u8(bytes)); t.log.push(bytes[4]); if (r) setImmediate(() => r.forEach((x) => t.emit('sysex', u8(x)))); };
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 1e7 }, { deviceName: 'MS2000R' });
  const how = [];
  const request = client.request.bind(client);
  client.request = (b, o = {}) => { how.push(`${o.noReply ? 'send' : 'wait'} ${b[4].toString(16)}`); return request(b, o); };
  return { t, client, how, page: await libraryPage(client, ctx) };
}

test('MS2000: the Branch Library page sends a complete dump back as program writes, waiting for each answer (simulator)', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const sim = def.simulate();
    const { t, client, how, page } = await simPage(sim);
    // a complete dump (current program + all data) that differs from the unit everywhere
    const progs = Array.from({ length: 128 }, (_, i) => { const d = MS.initProgram(); d.set([...`Sent ${MS.slotLabel(0, i)}`.padEnd(12)].map((c) => c.charCodeAt(0))); d[38 + 20] = i; return d; });
    const glob = MS.initGlobal(); glob[0] = 7; glob[6] ^= 0x40;
    const edit = MS.initProgram(); edit.set([...'Edit Buffer '].map((c) => c.charCodeAt(0)));
    const allData = joinMsgs([...progs, glob]);
    const dump = joinMsgs([u8(MS.msg.program(ctx, edit)), u8([0xf0, 0x42, 0x30, 0x58, 0x50, ...MS.pack(allData), 0xf7])]);
    const toast = await page.send('Complete dump', dump);
    assert.match(toast, /^Sent "Complete dump"$/);
    progs.forEach((d, i) => assert.deepEqual(Array.from(sim.programs[i]), Array.from(d), MS.slotLabel(0, i)));
    assert.deepEqual(Array.from(sim.glob), Array.from(glob));
    assert.deepEqual(Array.from(sim.state.edit), Array.from(edit), 'the edit buffer as the dump holds it');
    assert.equal(how.filter((x) => x.startsWith('send')).length, 0, 'every message waited for its answer');
    assert.deepEqual([how.filter((x) => x === 'wait 40').length, how.filter((x) => x === 'wait 11').length, how.filter((x) => x === 'wait 51').length], [130, 128, 1]);
    assert.deepEqual(how.slice(0, 4), ['wait 40', 'wait 40', 'wait 11', 'wait 40'], 'the edit buffer, then each program into the edit buffer and its write');
    assert.ok(!t.log.includes(0x50), 'the 37 KB message itself is not sent');
    // a selection: two programs and the edit buffer
    sim.programs[2] = MS.initProgram(); sim.programs[5] = MS.initProgram();
    how.length = 0;
    await page.send('Complete dump', dump, ['Program A03', 'Program (edit buffer)']);
    assert.deepEqual(how, ['wait 40', 'wait 11', 'wait 40']);
    assert.deepEqual(Array.from(sim.programs[2]), Array.from(progs[2]));
    assert.notDeepEqual(Array.from(sim.programs[5]), Array.from(progs[5]), 'only what was selected');
    assert.deepEqual(Array.from(sim.state.edit), Array.from(edit));
    // Memory Protect on: every write answered 22, counted as refused
    sim.state.protect = true;
    const refused = await page.send('Bank', u8([0xf0, 0x42, 0x30, 0x58, 0x4c, ...MS.pack(joinMsgs(progs)), 0xf7]));
    assert.match(refused, /128 refused by the MS2000/);
    client.dispose();
  } finally { restore(); }
});

test('MS2000 OS 1.05: the Branch Library page sends items back and the OS writes them', { skip: !existsSync(OS_IMAGE) }, async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { Ms2000Os } = await import('../tools/korg/ms2000_texts.mjs');
    const { DeviceClient } = await import('../js/core/midi/device-client.js');
    const { libraryPage, EmuTransport, readUnit, rotated } = await import('../tools/korg/ms2000_sendback.mjs');
    const os = new Ms2000Os();
    os.m.mem[0x403206 + 5] &= 0xfe; // Memory Protect off
    const t = new EmuTransport(os);
    const client = new DeviceClient(t, { minGap: 1, timeout: 2500, bytesPerSecond: 2900 }, { deviceName: 'MS2000R' });
    const page = await libraryPage(client, ctx);
    const s0 = await readUnit(client, ctx);
    // A03 and H09 (a synth and a vocoder program) swapped, Mst.Tune changed, A10 as the edit buffer
    const r = rotated(s0.data, [2, 120], s0.data.slice(9 * 254, 10 * 254), ctx);
    r.data[128 * 254] = 3;
    const bytes = joinMsgs([sysexMessages(r.bytes)[0], u8([0xf0, 0x42, 0x30, 0x58, 0x50, ...MS.pack(r.data), 0xf7])]);
    t.log.length = 0;
    const toast = await page.send('Two programs', bytes, ['Program A03', 'Program H09', 'Global (from all data)', 'Program (edit buffer)']);
    assert.match(toast, /^Sent /);
    assert.deepEqual(t.log.filter((x) => x.dir === 'in').map((x) => x.f), [0x23, 0x21, 0x23, 0x21, 0x23, 0x23], 'the OS answers each in turn');
    const s1 = await readUnit(client, ctx);
    assert.deepEqual(Array.from(s1.data), Array.from(r.data), 'the two programs and the global written, the rest as it was');
    assert.deepEqual(Array.from(s1.current), Array.from(s0.data.slice(9 * 254, 10 * 254)), 'the edit buffer item last');
    client.dispose();
  } finally { restore(); }
});

// The full send-back of a rotated complete dump through the page into the OS 1.05 (tools/korg/ms2000_sendback.mjs
// emu, about a minute) and on the unit (... live: the unit's complete dump, a rotated one, the backup).
const SENDBACK_EMU = 're/ms2000/work/sendback_emu.json';
const SENDBACK_LIVE = 're/ms2000/live/stage3/sendback.json';
test('MS2000: recorded send-backs: the OS 1.05 and the MS2000R took every program, the global and the edit buffer', { skip: !existsSync(SENDBACK_EMU) && !existsSync(SENDBACK_LIVE) }, () => {
  if (existsSync(SENDBACK_EMU)) {
    const [sent, whole] = JSON.parse(readFileSync(SENDBACK_EMU, 'utf8')).steps;
    assert.ok(sent.allEqual && sent.editEqual && /^Sent /.test(sent.toast), JSON.stringify(sent));
    assert.deepEqual([sent.sent['out 40'], sent.sent['out 11'], sent.sent['out 51'], sent.sent['in 21'], sent.sent['in 23']], [130, 128, 1, 128, 131]);
    assert.ok(whole.allEqual && whole.userSectorEqual, 'the same user memory as the dump sent whole');
  }
  if (existsSync(SENDBACK_LIVE)) {
    const steps = JSON.parse(readFileSync(SENDBACK_LIVE, 'utf8')).steps;
    for (const name of ['complete dump sent back', 'rotated dump sent back', 'backup sent back']) {
      const s = steps.find((x) => x.name === name);
      assert.ok(s && s.allEqual && s.editEqual && s.globalEqual && !s.programsDiffer.length && /^Sent /.test(s.toast), `${name}: ${JSON.stringify(s)}`);
      assert.deepEqual([s.sent['out 40'], s.sent['out 11'], s.sent['out 51'], s.sent['in 21'], s.sent['in 23']], [130, 128, 1, 128, 131], name);
    }
    const end = steps.find((x) => x.name === 'end state');
    assert.ok(end.currentEqual && end.allDataEqual && end.globalEqual && end.programsEqual && end.modeEqual, JSON.stringify(end));
  }
});

test('MS2000: translator round trip with another VA: a JP-8080 patch into a program and back', async () => {
  const { patchFromObject, objectFromPatch, loadMode } = await import('../js/devices/patches.js');
  const { getDevice } = await import('../js/devices/registry.js');
  const jdef = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const jo = jdef.objects.find((o) => o.key === 'patch');
  const raw = jo.init();
  raw.set([...'BA Translate    '].map((c) => c.charCodeAt(0)));
  raw[0x1e] = 5; raw[0x21] = 0; raw[0x22] = 1; raw[0x23] = 37; // SAW, SQUARE an octave up, sync
  raw[0x29] = 70; raw[0x2a] = 90; raw[0x2e] = 100; raw[0x47] = 1; // cutoff, resonance, env depth, mono
  const ms = getDevice('korg-ms2000');
  const jp = patchFromObject(getDevice('roland-jp8080'), jdef, jo, raw);
  assert.equal(loadMode(ms, def, prog, jp), 'translate');
  const r = objectFromPatch(ms, def, prog, jp);
  const v = (k) => readParam(r.data, MS.PROGRAM.find((p) => p.key === k));
  assert.equal(prog.name(r.data), 'BA Translate');
  assert.deepEqual([v('c10'), v('t1_9'), v('t1_d'), v('t1_e'), v('t1_f'), v('t1_15'), v('t1_16'), v('t1_0')], [0, 0, 1, 2, 12, 70, 90, 0], 'Single: Saw, Squ, Sync, +12, cutoff, resonance, Mono');
  for (const p of MS.PROGRAM) {
    const q = p.dynamic ? { ...p, ...p.dynamic(r.data) } : p;
    if (q.hidden) continue;
    const x = readParam(r.data, q);
    const rg = paramRange(q);
    assert.ok(x >= rg.min && x <= rg.max, `${p.key} ${p.label} = ${x}`);
  }
  const back = objectFromPatch(getDevice('roland-jp8080'), jdef, jo, patchFromObject(ms, def, prog, r.data)).data;
  assert.deepEqual([0x1e, 0x21, 0x22, 0x23, 0x29, 0x2a, 0x2e, 0x47].map((o) => back[o]), [5, 0, 1, 37, 70, 90, 100, 1], 'the JP-8080 bytes come back');
});

test('OSC 1: Control 1 / 2 say what they change with each wave; DWGS only with Wave DWGS (the user, 2026-12-07)', async () => {
  const mk = (await import('../js/devices/defs/korg-microkorg.js')).default;
  for (const d0 of [def, mk]) {
    const prog = d0.objects.find((o) => o.key === 'program');
    const view = (d, sec, label) => { const p = prog.params.find((x) => x.section === sec && x.group === 'OSC 1' && x.label === label); return { ...p, ...p.dynamic(d, {}) }; };
    for (const [sec, at, voc] of [['t1', 38 + 7, false], ['t2', 146 + 7, false], ['voc', 38 + 7, true]]) {
      const d = prog.init();
      if (voc) d[16] = (d[16] & ~0x30) | (3 << 4); // Voice Mode Vocoder: the vocoder is shown
      else if (sec === 't2') d[16] = (d[16] & ~0x30) | (2 << 4); // Dual: timbre 2 is shown
      const labels = (w) => { d[at] = w; return ['Control 1', 'Control 2', 'DWGS'].map((l) => { const v = view(d, sec, l); return `${v.label}${v.readOnly ? ' (fixed)' : ''}`; }); };
      assert.deepEqual(labels(0), ['Waveform', 'LFO 1 Mod', 'DWGS (fixed)'], `${d0.id} ${sec} Saw`);
      assert.deepEqual(labels(1), ['Pulse Width', 'LFO 1 PWM', 'DWGS (fixed)']);
      assert.deepEqual(labels(3), voc ? ['Waveform', 'LFO 1 Mod', 'DWGS (fixed)'] : ['Cross Mod', 'LFO 1 X-Mod', 'DWGS (fixed)'], 'the vocoder\'s Sin has no cross modulation');
      assert.deepEqual(labels(5), ['Control 1 (fixed)', 'Control 2 (fixed)', 'DWGS'], 'DWGS: the MS2000 shows no Control 1 / 2 page');
      assert.deepEqual(labels(6), ['LPF Cutoff', 'Resonance', 'DWGS (fixed)']);
      assert.deepEqual(labels(7), ['In 1/2 Balance', 'LFO 1 Mod', 'DWGS (fixed)']);
      assert.equal(view(d, sec, 'Control 1').hidden, false, 'still shown in its voice mode');
    }
  }
});
