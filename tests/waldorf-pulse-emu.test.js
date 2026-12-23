// The Pulse / Pulse Plus editor against the units' own OS 2.01, run in an emulator of the board (tools/waldorf/). Needs
// the firmware and the initialised memory in re/waldorf/pulse; skipped without them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const RE = new URL('../re/waldorf/pulse/', import.meta.url);
const TOOL = new URL('../tools/waldorf/pulse-board.mjs', import.meta.url);
const MODELS = [['waldorf-pulse-plus', 'plus201', 0xb452], ['waldorf-pulse', 'pulse201', 0xb1f0]];
const ready = fs.existsSync(TOOL) && MODELS.every(([, f]) => fs.existsSync(new URL(`fw/${f}.bin`, RE)) && fs.existsSync(new URL(`${f}.state.json`, RE)));
const { PulseBoard, segText } = ready ? await import(TOOL.href) : {};
const { memoryForm, SIZE, DATA, CLOCK_TICKS, RHYTHMS, _test, initProgram } = await import('../js/devices/defs/waldorf-pulse-common.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');

function board(file) {
  const b = new PulseBoard(fs.readFileSync(new URL(`fw/${file}.bin`, RE)));
  const s = JSON.parse(fs.readFileSync(new URL(`${file}.state.json`, RE)));
  b.ee.set(s.ee); b.ee2.set(s.ee2); b.run(1000);
  while (b.ram[0x7e] === 255) b.run(20);
  b.run(700);
  return b;
}
function ask(b, bytes, max = 4000) {
  b.out = []; b.outAt = []; b.send(Array.from(bytes));
  for (let i = 0; i < max && b.out.at(-1) !== 0xf7; i++) b.run(1);
  b.run(2);
  return b.out;
}
const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set() };
/** The definition's own calls on the emulated unit. */
const apiOf = (b) => ({ ctx, send: (m) => b.midi(Array.from(m), 30), request: async (bytes, match, decode) => { const r = ask(b, bytes); assert.ok(match(r), `answer to ${Buffer.from(bytes).toString('hex')}: ${Buffer.from(r).toString('hex')}`); return decode(r); } });
let seed = 1;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
function randomProgram(params) {
  const d = initProgram();
  for (const p of params) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); }
  return d;
}
const hex = (d) => Buffer.from(d.slice(0, DATA)).toString('hex');
// what the display writes for the lists (its S is a 5, its O a 0); numbers are compared as numbers
const src = Array.from({ length: 16 }, (_, i) => `5.${String(i).padStart(2, '0')}`);
const dst = src.map((x) => `d${x.slice(1)}`);
const TRIG = ['5G1', '5G2', 'rt1', 'rt2'];
const SHOWN = {
  8: ['PL5', '5At', 'tri', 'tr2'], 12: ['PL5', '5At', 'tri', 'Cr5'], 18: ['PL5', '5At', 'tri', '0FF'], 14: ['0FF', '0n'], 15: ['0FF', '0n'], 32: TRIG, 38: TRIG,
  24: ['5in', 'tri', '5At', 'PL5', '5-H', 'tr.C', '5A.C', 'PL.C'], 42: ['nor', 'FnG'], 56: ['0FF', '0n', 'HLd'],
  60: ['UP', 'dn', 'ALt', 'rnd', 'A.UP', 'A.dn', 'A.AL'], 57: Array.from({ length: 10 }, (_, i) => String(i + 1)),
  58: ['1', '2', '2t', '2', '4', '4t', '4', '8', '8t', '8', '16', '16t', '16', '32', '32t', '32', ...Array.from({ length: 16 }, (_, i) => `r${i + 1}`)],
  40: src, 66: src, 44: src, 47: src, 50: src, 53: src, 72: src, 46: dst, 49: dst, 52: dst, 55: dst,
};
const plain = (t) => String(t).replace(/[ _]/g, '');
/** The editor's text of a value as the display would write it. */
function asDisplay(p, v) {
  if (SHOWN[p.byte]) return SHOWN[p.byte][v];
  const t = formatParam(p, v);
  if (p.byte === 70) return t === 'Center' ? 'cnt' : t.replace('R', 'r');
  if (t === 'Off') return '0FF';
  if (t === 'MIDI clock') return 'Mid';
  return String(parseInt(t, 10));
}

for (const [id, file, table] of MODELS) {
  test(`${id}: every value by its controller, whole programs, the display's text, memory`, { skip: !ready }, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default;
    const obj = def.objects[0];
    const b = board(file);
    const api = apiOf(b);
    const edit = () => { const r = ask(b, obj.request(ctx)); assert.ok(obj.match(r)); return obj.decode(r); };

    // whole programs into the edit buffer and back
    for (let i = 0; i < 40; i++) { const d = randomProgram(obj.params); d[DATA] = i; b.midi(obj.sendAll.build(d, ctx), 20); const g = edit(); assert.equal(hex(g), hex(d)); assert.equal(g[DATA], i); }

    // live edits: every value of every parameter that has a controller
    let edits = 0;
    const d = randomProgram(obj.params);
    b.midi(obj.sendAll.build(d, ctx), 20);
    const ps = obj.params.filter((p) => !p.readOnly);
    for (const p of ps) {
      const { min, max } = paramRange(p);
      for (let v = min; v <= max; v++) { if (!writeParam(d, p, v)) continue; b.midi(obj.sendParam(p, v, d, ctx), 3); edits++; if (p.cc == null || v === min || v === max) b.run(20); }
      assert.equal(hex(edit()), hex(d), `${p.group} ${p.label}`);
    }
    assert.ok(edits > 4000, String(edits));

    // the display: the OS's own knob routines show each value as the editor writes it
    let texts = 0;
    const seen = new Set();
    const Z = initProgram();
    for (let page = 0; page < 12; page++) for (let k = 0; k < 6; k++) {
      const o = table + 24 * page + 4 * k;
      const pc = (b.read(o) << 8) | b.read(o + 1);
      const ram = b.read(o + 2);
      const cc = b.read(o + 3);
      if (ram === 0x4e || (page % 6 === 4 && k >= 4)) continue; // the unit select; the settings pages
      const slot = cc >= 0x6c && cc <= 0x6e;
      for (let u = 0; u < (slot ? (def.objects.length > 3 ? 5 : 4) : 1); u++) {
        const want = u === 4 ? cc - 0x6c + 22 : cc + (slot ? 3 * u : 0);
        if (u === 4 && cc === 0x6e) continue; // CV 2 has no destination
        const p = obj.params.find((x) => x.cc === want);
        assert.ok(p, `page ${page} knob ${k} cc ${cc}`);
        seen.add(p.key);
        const { min, max } = paramRange(p);
        for (let v = min; v <= max; v++) {
          const x = Uint8Array.from(Z); writeParam(x, p, v);
          b.midi(obj.sendAll.build(x, ctx), 1); b.run(3); b.ram[0x4e] = u;
          b.call(pc, { a: 0, b: 0, x: ram });
          assert.equal(plain(segText(b.segs)), asDisplay(p, v), `${p.group} ${p.label} ${v}`); texts++;
        }
      }
    }
    assert.deepEqual(ps.filter((p) => p.cc != null && !seen.has(p.key)).map((p) => p.key), [], 'every parameter is on the panel');
    assert.ok(texts > 4000, String(texts));

    // store: programs one after the other at the editor's pace, then read back, with Hold in the edit buffer
    const mem = [];
    for (let n = 0; n < 40; n++) { mem[n] = randomProgram(obj.params); const m = obj.slots.store(0, n, ctx, mem[n]); b.midi(m, def.gapAfter(m)); }
    const hold = initProgram(); hold[_test.at(56)] = 2; hold[DATA] = 20;
    for (let n = 0; n < 40; n++) { if (n % 5 === 0) b.midi(obj.sendAll.build(hold, ctx), 30); assert.equal(hex(await obj.slots.fetch(api, 0, n)), hex(memoryForm(mem[n])), `program ${n + 1}`); }
    // recall: program change, then the edit buffer (Hold leaves its mark in the tune's lowest bit)
    for (const n of [0, 9, 10, 39]) { b.midi(obj.slots.recall(0, n, ctx), 500); const g = edit(); assert.equal(g[DATA], n); g[_test.at(7)] &= 126; assert.equal(hex(g), hex(memoryForm(mem[n]))); }
    // factory programs as the unit plays them
    for (const i of [0, 30, 49, 50, 52, 58]) { const f = await obj.slots.fetch(api, 1, i); b.midi(obj.slots.recall(1, i, ctx), 500); assert.equal(hex(edit()), hex(f), `program ${41 + i}`); }

    // a complete dump, saved, sent to another unit
    const results = [];
    b.midi(obj.sendAll.build(hold, ctx), 30);
    for (const step of def.fullDump) { const s = step.request ? { ...def.requests.find((r) => r.label === step.request), ...step } : step; const r = Uint8Array.from(ask(b, s.bytes(ctx))); assert.ok(s.accept(r), step.label || step.request); results.push({ step: s, messages: [r], count: 1 }); }
    await def.afterFullDump({ results });
    const two = board(file);
    for (const m of results.flatMap((r) => r.messages)) two.midi(Array.from(m), Math.max(30, def.gapAfter(m)));
    for (let n = 0; n < 40; n++) assert.equal(hex(await obj.slots.fetch(apiOf(two), 0, n)), hex(memoryForm(mem[n])), `restored ${n + 1}`);
    assert.equal(two.overruns + b.overruns, 0);
  });

  test(`${id}: settings, taken and read back, with the display's text`, { skip: !ready }, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default;
    const b = board(file);
    const [shower] = id.endsWith('plus') ? [0xd9c6] : [null];
    const index = { tune: 0, channel: 1, controlX: 2, cvChannel: 4, cvAdjust: 5, cvTranspose: 6, gateIn: 7, gateOut: 8, cvCurve: 9, cvOutAdjust: 10, cvOffset: 11 };
    const ch = (v) => (v === 0 ? null : v < 17 ? `c.${v}` : v === 17 ? 'A.0M' : `A.${v - 17}`);
    const text = (p, v) => ({
      tune: () => formatParam(p, v).replace(' Hz', ''), channel: () => ch(v) || 'c.0M', controlX: () => (v === 127 ? 'C.1n' : String(v)), cvChannel: () => ch(v) || '0FF',
      gateIn: () => ['UP', 'dn'][v], gateOut: () => ['5L', '12L', '5H', '12H'][v], cvCurve: () => ['L0G', 'Lin'][v],
    }[p.key] || (() => String(parseInt(formatParam(p, v), 10))))();
    const screen = shower ? board(file) : null;
    let n = 0; let texts = 0;
    for (const obj of def.objects.slice(1)) {
      for (const p of obj.params.filter((x) => !x.readOnly)) {
        const vals = p.options ? p.options.map(([v]) => v) : [p.min, p.min + 1, 63, 64, 65, p.max - 1, p.max];
        for (const v of [...new Set(vals)]) {
          const d = obj.init();
          writeParam(d, p, v);
          b.midi(p.send(v, ctx, d), 100);
          // the unit stores by itself some time later (a flag at 97h until then); the editor waits 5 s before it reads
          let ms = 100; while (b.ram[0x97] & 4) { b.run(20); ms += 20; } b.run(1000);
          assert.ok(ms < 4800, `stored after ${ms} ms`);
          const r = ask(b, obj.request(ctx));
          assert.ok(obj.match(r), obj.label);
          const g = obj.decode(r);
          if (shower && index[p.key] !== undefined) { // the OS's display routine, on a unit of its own (the call upsets its timers)
            screen.midi(p.send(v, ctx, d), 60); screen.ram[0x1a8] = index[p.key]; screen.call(shower, { a: 0, b: 0, x: 0xb5 });
            assert.equal(plain(segText(screen.segs)), text(p, v), `${p.label} ${v}`); texts++;
          }
          if (obj.key === 'global') g[0] = d[0]; // the program selected last
          assert.deepEqual([...g], [...d], `${obj.label} ${p.label} ${v}`); n++;
        }
      }
    }
    assert.ok(n > 60, String(n));
    if (shower) assert.ok(texts > 80, String(texts));
    if (!id.endsWith('plus')) assert.equal(ask(b, [0xf0, 0x3e, 0x0b, 0x7f, 0x49, 0xf7], 300).length, 0, 'no CV settings in the Pulse');
  });

  test(`${id}: the unit's knobs move the editor; arpeggiator steps against a MIDI clock`, { skip: !ready }, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default;
    const obj = def.objects[0];
    const b = board(file);
    let d = initProgram();
    b.midi(obj.sendAll.build(d, ctx), 50);
    b.out = [];
    for (let k = 0; k < 6; k++) for (const v of [20, 90, 160, 230]) { b.pots[k] = v; b.run(60); }
    let status = 0; let got = 0;
    for (let i = 0; i < b.out.length;) { if (b.out[i] & 0x80) { status = b.out[i++]; continue; } const next = obj.receive([status, b.out[i], b.out[i + 1]], d, ctx); if (next) { d = next; got++; } i += 2; }
    assert.ok(got >= 12, `${got} knob messages`);
    assert.equal(hex(obj.decode(ask(b, obj.request(ctx)))), hex(d));

    const p = initProgram(); p[_test.at(56)] = 1;
    for (let clock = 0; clock < 32; clock++) {
      // 1/1 runs on the internal tempo only (DFAE takes 96 off the MIDI clock count before it is compared): 300 BPM
      const own = clock === 0;
      p[_test.at(59)] = own ? 127 : 0; p[_test.at(58)] = clock;
      b.midi(obj.sendAll.build(p, ctx), 30); b.midi([0xfa], 2); b.midi([0x90, 60, 100], 3); b.midi([0x90, 67, 100], 3);
      const at = []; let last = b.ram[0x5a];
      for (let t = 0; t < (own ? 3000 : clock < 4 ? 400 : 250); t++) { if (own) b.run(1); else b.midi([0xf8], 4); if (b.ram[0x5a] !== last) { at.push(t); last = b.ram[0x5a]; } }
      b.midi([0x80, 60, 0], 3); b.midi([0x80, 67, 0], 3); b.midi([0xfc], 60);
      const steps = at.slice(1).map((t, i) => t - at[i]);
      if (own) { assert.ok(steps.length > 1 && steps.every((s) => Math.abs(s - 800) < 4), `1/1 at 300 BPM: ${steps.join(' ')} ms`); continue; }
      const list = clock < 16 ? [CLOCK_TICKS[clock]] : RHYTHMS[clock - 16];
      assert.ok(steps.length > 1, `clock ${clock}: ${steps.length} steps`);
      assert.ok(list.some((_, o) => steps.every((s, i) => s === list[(i + o) % list.length])), `clock ${clock}: ${steps.join(' ')}`);
      if (clock >= 16) assert.equal(RHYTHMS[clock - 16].reduce((x, y) => x + y, 0), 96);
    }
  });
}
test('the data length', () => { assert.equal(SIZE, 70); assert.equal(readParam(initProgram(), { offset: _test.at(68), min: 0, max: 127 }), 100); });
