// Korg microKORG XL (korg-microkorg-xl.js, data from its OS 1.04 in korg-microkorg-xl-os.js; the XL+ has its own
// test, korg-microkorg-xl-plus.test.js). With the OS
// image present (re/, not in git: re/microkorg-xl/fw/zip/microKORGXL_SYS_0104.VSB) the OS runs on the SH-3 core
// (tools/korg/mkxl_fw.mjs): every value text of the editor is compared with the OS formatters' text, and every value
// the editor writes with the bytes the OS's own parameter setter writes; and the whole OS boots on the board
// (tools/korg/mkxl_machine.mjs) where the check plan (tools/korg/mkxl_check.mjs --quick) runs the editor's messages
// through its receiver.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, * as XL from '../js/devices/defs/korg-microkorg-xl.js';
import { RECORDS, FX_TYPES, GLOBAL_RECORDS } from '../js/devices/defs/korg-microkorg-xl-os.js';
import { deviceFamily } from '../js/devices/families.js';
import { getDevice } from '../js/devices/registry.js';

const VSB = 're/microkorg-xl/fw/zip/microKORGXL_SYS_0104.VSB';
const hasOs = existsSync(VSB);
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const u8 = (m) => Uint8Array.from(m);
const shown = (p, data, v) => {
  const dyn = p.dynamic ? p.dynamic(data) : {};
  const q = { ...p, ...dyn };
  if (q.options) return q.options.find(([k]) => k === v)?.[1];
  return q.format ? q.format(v) : String(v);
};

test('microKORG XL: identity (family 7E 00, member 00 00), messages, sizes', () => {
  const id = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x7e, 0x00, 0x00, 0x00, 0x04, 0x01, 0x01, 0x00, 0xf7]); // as OS 1.04 sends it
  assert.ok(def.identity(id));
  assert.equal(def.describeIdentity(id), 'Korg microKORG XL (OS 1.04)');
  assert.deepEqual(XL.msg.programRequest(ctx), [0xf0, 0x42, 0x30, 0x7e, 0x10, 0xf7]);
  assert.deepEqual(XL.msg.oneProgramRequest({ deviceId: 3 }, 77), [0xf0, 0x42, 0x33, 0x7e, 0x1c, 77, 0, 0xf7]);
  assert.deepEqual(XL.msg.writeProgram(ctx, 127), [0xf0, 0x42, 0x30, 0x7e, 0x11, 127, 0, 0xf7]);
  // 41: ID, sub ID, value, each 14 bits LSB first; the value is the shown value (two's complement)
  assert.deepEqual(XL.msg.param(ctx, 0x21, 0x34, -5), [0xf0, 0x42, 0x30, 0x7e, 0x41, 0x21, 0, 0x34, 0, 0x7b, 0x7f, 0xf7]);
  assert.deepEqual(XL.msg.param(ctx, 0x60, 0, 300), [0xf0, 0x42, 0x30, 0x7e, 0x41, 0x60, 0, 0, 0, 0x2c, 0x02, 0xf7]);
  // the OS receiver takes 346 program bytes (NOTE 1 of the MIDI implementation says 342 -> 391): 396 packed; global 100 -> 115
  assert.equal(XL.PROGRAM_SIZE, 346);
  assert.equal(XL.msg.program(ctx, XL.initProgram()).length, 5 + 396 + 1);
  assert.equal(XL.msg.global(ctx, XL.initGlobal()).length, 5 + 115 + 1);
  assert.deepEqual(XL.unpack(XL.pack(XL.initProgram())).slice(0, 346), XL.initProgram());
  assert.equal(XL.progLabel(0), 'A11');
  assert.equal(XL.progLabel(127), 'B88');
  assert.equal(XL.progLabel(XL.progOf(4, 9)), 'B52');
  assert.equal(deviceFamily({ id: 'korg-microkorg-xl' }), 'va');
  assert.ok(getDevice('korg-microkorg-xl'));
});

test('microKORG XL: every program byte is one OS record or a dummy byte; no overlapping bits', () => {
  const owner = Array.from({ length: XL.PROGRAM_SIZE }, () => 0);
  const own = (p) => {
    const bytes = p.size === 2 ? [p.offset, p.offset + 1] : [p.offset];
    const mask = p.bits ? ((1 << p.bits) - 1) << p.shift : 0xff;
    for (const b of bytes) { assert.equal(owner[b] & mask, 0, `${p.key} overlaps at byte ${b}`); owner[b] |= mask; }
  };
  for (let i = 0; i < 8; i++) owner[i] = 0xff; // the name (records 0-7)
  for (const p of XL.PROGRAM) own(p);
  // the bytes no OS record covers: the dummy bytes of Tables 1-6 (the INIT program of the OS holds FFh or 00h there)
  const free = [];
  owner.forEach((m, i) => { if (m !== 0xff) free.push(`${i}:${(~m & 0xff).toString(16)}`); });
  // (Tables 1-6: not use / dummy; they match the free bits exactly, but for the LFO start phase: bits 0-4 of LFO bytes
  // +68 / +72, which OS 1.04 reads with Key Sync; the editor has them as parameters)
  assert.deepEqual(free, [
    '8:f', '9:ff', '10:ff', '11:ff', '19:ff', '20:f0', '23:3f', '24:ff', '31:ff', '32:c0', '36:ff', '37:cc', '43:ff', '44:cc',
    '57:cf', '58:f0', '63:ff', '69:ff', '75:ff', '81:ff', '82:f0', '85:e0', '86:f0', '89:e0', '115:ff',
    '116:f0', '119:3f', '120:ff', '127:ff', '128:c0', '132:ff', '133:cc', '139:ff', '140:cc', '153:cf', '154:f0', '159:ff',
    '165:ff', '171:ff', '177:ff', '178:f0', '181:e0', '182:f0', '185:e0', '208:1c', '248:80', '249:ff',
    '286:80', '287:ff', '288:e0', '289:e0', '310:80', '311:ff', '312:e0', '313:e0', '336:3f', '337:ff', '338:8', '343:ff',
    '344:ff', '345:ff',
  ]);
});

test('microKORG XL: the parameters follow the OS records (41 ID / sub ID, byte, range, bias)', () => {
  const byRec = new Map(RECORDS.map((r) => [r[0], r]));
  const init = XL.initProgram();
  for (const p0 of XL.PROGRAM.filter((x) => x.rec !== undefined && byRec.has(x.rec))) {
    const p = p0.dynamic ? { ...p0, ...p0.dynamic(init) } : p0;
    const [rec, id, sub, , , , min, max, bias] = byRec.get(p.rec);
    const timbre = p.key.startsWith('t2_') ? 1 : 0;
    assert.equal(p.id, id + timbre * 0x10, p.key);
    assert.equal(p.sub, sub, p.key);
    if (rec !== 58) assert.deepEqual([p.min, p.max], [min, max], p.key);
    assert.equal(p.bias || 0, bias, p.key);
  }
  // OSC1 Control 1 / 2 follow the wave and OSC MOD (OSC1_CLASSES): AUDIO IN makes Control 1 bipolar, VPM Control 2
  // 0-31 stored x 4, PCM/DWGS shows the wave select (byte 19) instead
  const c1 = XL.PROGRAM.find((x) => x.key === 't1_56'), c2 = XL.PROGRAM.find((x) => x.key === 't1_57'), pcm = XL.PROGRAM.find((x) => x.key === 't1_58');
  const w = XL.initProgram();
  XL.PROGRAM.find((x) => x.key === 't1_54').set(w, 7);
  assert.deepEqual([c1.dynamic(w).min, c1.dynamic(w).max, w[33], c1.get(w), c2.dynamic(w).hidden, w[34]], [-63, 63, 64, 0, true, 0]);
  XL.PROGRAM.find((x) => x.key === 't1_54').set(w, 1);
  XL.PROGRAM.find((x) => x.key === 't1_55').set(w, 3);
  c2.set(w, 10);
  assert.deepEqual([w[32], w[34], c2.get(w), c2.dynamic(w).format(10)], [0x31, 40, 10, '11']);
  XL.PROGRAM.find((x) => x.key === 't1_54').set(w, 6);
  assert.deepEqual([w[32], c1.dynamic(w).hidden, c2.dynamic(w).hidden, pcm.dynamic(w).hidden], [6, true, true, undefined]);
  // effect parameters: 20 per slot, their ranges and bias from the effect type (the OS effect descriptors)
  const d = XL.initProgram();
  d[286] = 16; // FX1 Ring Mod
  const off = XL.PROGRAM.find((p) => p.key === 'fx1_p4');
  assert.deepEqual([off.dynamic(d).min, off.dynamic(d).max, off.dynamic(d).bias], [-48, 48, 64]);
  assert.equal(FX_TYPES[16].params.length, 15);
  assert.ok(XL.PROGRAM.find((p) => p.key === 'fx1_p16').dynamic(d).hidden);
  assert.equal(GLOBAL_RECORDS.length, 96);
  // MIDI channels page: timbre 2's channel (T2.MIDI.CH, byte 13) on the Timbre 2 tab; every column finds its parameter
  const m = prog.multi;
  for (const [i, col] of [[1, 'MIDI Ch'], [0, 'Voice Assign'], [1, 'Voice Assign'], [0, 'Level'], [1, 'Transpose']]) {
    assert.ok(prog.params.find((p) => p.section === m.section(i) && p.label === col), `${col} of part ${i + 1}`);
  }
  assert.equal(prog.params.find((p) => p.section === 't2' && p.label === 'MIDI Ch').offset, 13);
  // byte 15 bits 0-3: the Category of Korg's Sound Editor (record 28 of the OS, no display text)
  const cat = XL.PROGRAM.find((p) => p.key === 'p28');
  assert.deepEqual([cat.label, cat.offset, cat.bits, cat.readOnly, cat.options.length, cat.options[14][1]], ['Category', 15, 4, undefined, 16, 'Vocoder']);
});

test('microKORG XL: the INIT program and factory global of the OS read within range', () => {
  const d = XL.initProgram();
  assert.equal(XL.nameOf(d), 'INITPROG');
  for (const p of XL.PROGRAM) {
    if (p.readOnly) continue;
    const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
    if (q.hidden) continue;
    const v = p.get ? p.get(d) : readParam(d, q);
    assert.ok(v >= q.min && v <= q.max, `${p.key} = ${v}`);
  }
  const g = XL.initGlobal();
  for (const p of XL.GLOBAL) { const v = readParam(g, p); assert.ok(v >= p.min && v <= p.max, `${p.key} = ${v}`); }
});

test('microKORG XL: every value text equals the OS formatter text (program, all effect types, global)', { skip: !hasOs && 'no OS image in re/' }, async () => {
  const { XlMachine, sweep } = await import('../tools/korg/mkxl_fw.mjs');
  const { glyphs } = await import('../tools/korg/mkxl_gen.mjs');
  const T = sweep(new XlMachine());
  let n = 0;
  const d = XL.initProgram();
  for (const p0 of XL.PROGRAM) {
    const t = T.records[p0.rec];
    if (!t || p0.rec === 58) continue;
    const p = p0.dynamic ? { ...p0, ...p0.dynamic(d) } : p0;
    for (let v = p.min; v <= p.max; v++, n++) assert.equal(shown(p, d, v), glyphs(t[v - p.min]), `${p.key} ${v}`);
  }
  // OSC1 Control 1 / 2 in every wave / OSC MOD class
  const { OSC1_CLASSES } = await import('../js/devices/defs/korg-microkorg-xl-os.js');
  for (const c of OSC1_CLASSES) {
    const w = XL.initProgram();
    w[32] = c.wave | (c.mod << 4);
    for (const [k, rec] of [['c1', 56], ['c2', 57]]) {
      const p = XL.PROGRAM.find((x) => x.key === `t1_${rec}`);
      const q = { ...p, ...p.dynamic(w) };
      if (!c[k]) { assert.ok(q.hidden, `${k} class ${c.key} hidden`); continue; }
      for (let v = q.min; v <= q.max; v++, n++) assert.equal(shown(p, w, v), glyphs(T.osc1[c.key][k][v - q.min]), `${k} class ${c.key} ${v}`);
    }
  }
  for (const fx of FX_TYPES) {
    for (const s of [0, 1]) {
      d[[286, 310][s]] = fx.t;
      fx.params.forEach((q, k) => {
        const p = XL.PROGRAM.find((x) => x.key === `fx${s + 1}_p${k + 1}`);
        for (let v = q[2]; v <= q[3]; v++, n++) assert.equal(shown(p, d, v), glyphs(T.fx[fx.t][k][v - q[2]]), `${p.key} type ${fx.t} ${v}`);
      });
    }
  }
  const g = XL.initGlobal();
  for (const p of XL.GLOBAL) {
    const t = T.global[+p.key.slice(1)];
    if (!t) continue;
    for (let v = p.min; v <= p.max; v++, n++) assert.equal(shown(p, g, v), glyphs(t[v - p.min]), `${p.key} ${v}`);
  }
  assert.ok(n > 40000, `${n} values`);
});

test('microKORG XL: every value the editor writes equals what the OS parameter setter writes', { skip: !hasOs && 'no OS image in re/' }, async () => {
  const { XlMachine, records, EDIT_PTR } = await import('../tools/korg/mkxl_fw.mjs');
  const mx = new XlMachine();
  const recs = records(mx);
  const buf = mx.heap + 0x10000;
  const load = (d) => { for (let k = 0; k < 346; k++) mx.bus.w8(buf + k, d[k]); };
  const read = () => Uint8Array.from({ length: 346 }, (_, k) => mx.u8(buf + k));
  mx.bus.w32(EDIT_PTR, buf);
  mx.save(); // each setter call starts from this RAM (the OS caches the effect type it last saw)
  let n = 0;
  const base = XL.initProgram();
  for (const p of XL.PROGRAM) {
    if ((p.rec === undefined && !p.key.startsWith('fx')) || p.whole) continue; // formant hold: the 41 setter writes the low byte only
    const fxk = p.key.match(/^fx(\d)_p(\d+)$/);
    const types = fxk ? FX_TYPES.filter((t) => t.params.length >= +fxk[2]).map((t) => t.t) : [null];
    for (const t of types) {
      const d = Uint8Array.from(base);
      if (t !== null) d[[286, 310][+fxk[1] - 1]] = t;
      const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
      const rec = p.rec ?? (fxk ? (+fxk[1] === 1 ? 323 : 371) + +fxk[2] - 1 : null);
      if (rec === null || (q.hidden && !q.idle)) continue;
      const step = Math.max(1, Math.floor((q.max - q.min) / 40));
      for (let v = q.min; v <= q.max; v += step, n++) {
        const mine = Uint8Array.from(d);
        if (p.set) p.set(mine, v); else writeParam(mine, q, v);
        mx.restore();
        load(d);
        try { mx.call(recs[rec].set, [buf, p.id, p.sub, v], [], 400000); } catch (e) { assert.fail(`${p.key} = ${v}${t !== null ? ` (effect ${t})` : ''}: ${e.message}`); }
        // a sync switch also moves a CTRL assign (FUN_0c046408, after the setter on the 41 path: the check plan)
        const sw = fxk && t !== null && FX_TYPES[t].sync.some((x, j) => j % 3 === 0 && x === +fxk[2] - 1 && FX_TYPES[t].sync[j + 1]);
        const skip = sw ? [[286, 310][+fxk[1] - 1] + 2, [286, 310][+fxk[1] - 1] + 3] : [];
        const got = read(); const diff = []; got.forEach((x, i) => { if (x !== mine[i] && !skip.includes(i)) diff.push(`${i}: OS ${x} editor ${mine[i]}`); });
        assert.deepEqual(diff, [], `${p.key} = ${v}${t !== null ? ` (effect ${t})` : ''}`);
      }
    }
  }
  assert.ok(n > 3000, `${n} values`);
});

test('microKORG XL: every stored byte reads as the OS getter reads it (out-of-range bytes clamped as the OS does)', { skip: !hasOs && 'no OS image in re/' }, async () => {
  // factory programs hold bytes outside the ranges (band pans of 0, effect parameters with bit 7 set): every value
  // 0-255 of every field, effect parameters with every type, against the OS getter of its record
  const { XlMachine, records, EDIT_PTR } = await import('../tools/korg/mkxl_fw.mjs');
  const mx = new XlMachine();
  const recs = records(mx);
  const buf = mx.heap + 0x10000;
  mx.bus.w32(EDIT_PTR, buf);
  mx.save();
  const base = XL.initProgram();
  const bad = [];
  let n = 0;
  for (const p of XL.PROGRAM) {
    const fxk = p.key.match(/^fx(\d)_p(\d+)$/);
    if ((p.rec === undefined && !fxk) || p.size === 2) continue;
    for (const t of fxk ? FX_TYPES.filter((x) => x.params.length >= +fxk[2]).map((x) => x.t) : [null]) {
      const d = Uint8Array.from(base);
      if (t !== null) d[[286, 310][+fxk[1] - 1]] = t;
      const rec = p.rec ?? (+fxk[1] === 1 ? 323 : 371) + +fxk[2] - 1;
      const mask = p.bits ? ((1 << p.bits) - 1) << p.shift : 0xff;
      const seen = new Set();
      for (let raw = 0; raw < 256; raw++) {
        const x = Uint8Array.from(d);
        x[p.offset] = (x[p.offset] & ~mask) | (raw & mask);
        if (seen.has(x[p.offset])) continue;
        seen.add(x[p.offset]);
        const q = p.dynamic ? { ...p, ...p.dynamic(x) } : p;
        if (q.hidden && !q.idle) continue;
        mx.restore();
        for (let k = 0; k < 346; k++) mx.bus.w8(buf + k, x[k]);
        const os = mx.call(recs[rec].get, [buf, p.id, p.sub, 0], [], 400000) | 0;
        const mine = p.get ? p.get(x) : readParam(x, q);
        n++;
        if (os !== mine) bad.push(`${p.key}${t !== null ? `@${t}` : ''} ${x[p.offset]}: OS ${os} editor ${mine}`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 20), []);
  assert.ok(n > 30000, `${n} values`);
});

test('microKORG XL: the OS 1.04 booted on the board takes the editor messages (quick check plan)', { skip: !hasOs && 'no OS image in re/' }, async () => {
  // tools/korg/mkxl_check.mjs: identity, requests, the unlisted 12 / 4E / 7F, reads, a quarter of the parameters as 41
  // live edits (ends and middle, every effect type), name, whole loads, Store, Memory Protect, Play, global, the LCD
  // texts, the complete dump and the Branch Library send-back; the full plan (every value) is run by hand
  const { runChecks, sendBack } = await import('../tools/korg/mkxl_check.mjs');
  const res = runChecks({ quick: true, part: [0, 4] });
  res.sendBack = await sendBack({ quick: true });
  const failed = Object.entries(res).filter(([, r]) => !r.ok).map(([k, r]) => `${k}: ${JSON.stringify(r).slice(0, 400)}`);
  assert.deepEqual(failed, []);
  assert.ok(res.liveEdits.edits > 500, `${res.liveEdits.edits} live edits`);
});

/** An api whose client answers from the simulator. */
function simApi(sim) {
  const client = {
    s: { timeout: 50, bytesPerSecond: 1e9 },
    request: async (bytes, { match }) => {
      const r = (sim.handle(u8(bytes)) || []).map(u8).find((x) => match(null, x));
      if (!r) throw new Error('no answer');
      return { raw: r };
    },
  };
  return { g: { client }, ctx };
}

test('microKORG XL: only the settings in use show: ms or note by BPM Sync, Hz or note by LFO Sync; bands numbered; degrees', () => {
  const d = XL.initProgram(), P = (k) => XL.PROGRAM.find((p) => p.key === k);
  const seen = () => XL.PROGRAM.filter((p) => /^fx1_p/.test(p.key)).map((p) => p.dynamic(d)).filter((q) => !q.hidden).map((q) => q.label);
  const set = (label, v) => XL.PROGRAM.filter((p) => /^fx1_p/.test(p.key)).find((p) => p.dynamic(d).label === label).set(d, v);
  assert.deepEqual([d[286], seen(), P('fx1_knob1').dynamic(d).hidden], [0, [], true]);
  for (const t of FX_TYPES.slice(1)) {
    P('fx1_type').set(d, t.t);
    for (const on of [0, 1]) {
      for (const [sw, l] of [['BPM SYNC', 'BPM Sync'], ['LFO SYNC', 'LFO Sync']]) if (t.params.some((q) => q[0] === sw)) set(l, on);
      assert.equal(new Set(seen()).size, seen().length, `${t.name}: no name twice`);
      if (t.params.some((q) => q[0] === 'LFO SYNC')) assert.deepEqual([seen().includes('LFO Freq'), seen().includes('Sync Note')], [!on, !!on], t.name);
    }
  }
  P('fx1_type').set(d, 6); set('BPM Sync', 0);
  const delay = () => P('fx1_p5').dynamic(d).hidden ? P('fx1_p8').dynamic(d) : P('fx1_p5').dynamic(d);
  assert.match(shown({ ...delay(), dynamic: null }, d, 45), /^\d/);
  assert.deepEqual([!!P('fx1_p5').dynamic(d).hidden, !!P('fx1_p8').dynamic(d).hidden], [false, true]);
  assert.deepEqual([P('p238').label, P('p239').label, P('p269').label], ['Pan 1', 'Level 1', 'Level 16']);
  for (const p of XL.PROGRAM) for (const [, t] of (p.dynamic?.(d) || p).options || []) assert.doesNotMatch(String(t), /[\x00-\x1f]/, p.key);
  for (const t of FX_TYPES) { P('fx1_type').set(d, t.t); for (const p of XL.PROGRAM.filter((q) => /^fx1_p/.test(q.key))) for (const [, x] of p.dynamic(d).options || []) assert.doesNotMatch(String(x), /[\x00-\x1f]/, `${t.name} ${p.key}`); }
  assert.ok(!prog.multi.columns.some((c) => c.role === 'channel'), 'no list by channel: timbre 1 has none of its own');
});

test('microKORG XL: live edits (41), Store, fetch and names against the simulator', async () => {
  const sim = def.simulate();
  const api = simApi(sim);
  const d = await prog.fetch(api);
  assert.deepEqual(d, sim.state.edit);
  const mine = Uint8Array.from(d);
  for (const key of ['p25', 't1_83', 't2_83', 't2_221', 'p271', 'p403', 'p411', 'fx1_type', 'fx1_p7', 'fx2_p2', 'p29', 'p422']) {
    const p = XL.PROGRAM.find((x) => x.key === key);
    const q = p.dynamic ? { ...p, ...p.dynamic(mine) } : p;
    const v = q.min + ((q.max - q.min) >> 1) + 1 <= q.max ? q.min + ((q.max - q.min) >> 1) + 1 : q.min;
    if (p.set) p.set(mine, v); else writeParam(mine, q, v);
    for (const m of prog.sendParam(p, v, mine, ctx)) assert.deepEqual(sim.handle(u8(m)).map((r) => r[4]), m[4] === 0x41 ? [] : [0x23], key); // OS 1.04 answers no 41
  }
  assert.deepEqual(sim.state.edit, mine);
  // Store into B88, then read it back with 1C
  for (const m of prog.slots.store(7, 15, ctx, mine)) sim.handle(u8(m));
  assert.deepEqual(await prog.slots.fetch(api, 7, 15), mine);
  const names = [];
  await prog.slots.scanBank(api, 0, (i, n) => names.push(n));
  assert.equal(names.length, 16);
  assert.equal(names[8], 'Prog B11');
  const g = await glob.fetch(api);
  assert.equal(g.length, XL.GLOBAL_SIZE);
});

test('microKORG XL: Branch Library items, send-back answers, translator round trip', () => {
  const d = XL.initProgram();
  XL.setName(d, 'TestXL');
  const items = def.libraryItems([u8(XL.msg.oneProgram(ctx, 5, d)), u8(XL.msg.global(ctx, XL.initGlobal())), u8(XL.msg.program(ctx, d))]);
  assert.deepEqual(items.map((i) => i.label), ['Program A16', 'microKORG XL global dump', 'Program (edit buffer)']);
  assert.equal(items[0].name, 'TestXL');
  assert.equal(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x7e, 0x23, 0xf7])), 'answers of the microKORG XL (not data it takes)');
  assert.ok(def.awaitOnSend(u8(XL.msg.writeProgram(ctx, 1))));
  assert.ok(def.recognise(u8(XL.msg.program(ctx, d))));
  assert.equal(def.recognise(u8([0xf0, 0x42, 0x30, 0x58, 0x40, 0xf7])), false); // a microKorg dump
  const c = prog.toCommon(d);
  assert.equal(c.name, 'TestXL');
  assert.deepEqual(prog.fromCommon(c).data, d);
  const foreign = { ...c, extra: undefined };
  const back = prog.fromCommon(foreign).data;
  assert.equal(back.length, XL.PROGRAM_SIZE);
  assert.equal(back[16 + 30], d[16 + 30]); // cutoff 1
});
