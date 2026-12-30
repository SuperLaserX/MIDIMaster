// The FS1R editor against the FS1R's own OS 1.20 in an emulator (tools/yamaha/fs1r_unit.mjs; docs/devices/yamaha-fs1r.md). Skipped without the
// ROM, which is not part of the project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-fs1r.js';
import * as F from '../js/devices/defs/yamaha-fs1r-format.js';
import * as D from '../js/devices/defs/yamaha-fs1r-data.js';
import * as Q from '../js/devices/defs/yamaha-fs1r-fseq.js';
import { fromDx } from '../js/devices/defs/yamaha-fs1r-dx.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const TOOL = new URL('../tools/yamaha/fs1r_unit.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL).catch(() => null) : null;
const skip = !tool || !(() => { try { return tool.haveRom('v120'); } catch { return false; } })() ? 'no FS1R ROM or emulator here' : false;
const [V, P, S4, S] = def.objects, ctx = { deviceId: 0, channel: 0, data: {} }, list = (o) => (Array.isArray(o[0]) ? o : [o]), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
/** The bytes that differ, by place. */
const same = (got, want, what) => assert.equal(got ? [...want].map((x, i) => (got[i] === x ? '' : `${i < F.OPS || want.length !== F.VOICE_SIZE ? i.toString(16) : `${Math.floor((i - F.OPS) / F.OP_SIZE) + 1}+${((i - F.OPS) % F.OP_SIZE).toString(16)}`}:${x}>${got[i]}`)).filter(Boolean).join(' ') : 'no answer', '', what);
let U = null;
const unit = () => { U ??= tool.unit(); U.back(); return U; };
const read = (u, a) => { const d = u.read(a, a[0] >> 1 === 0x30 ? 9000 : 4500); return d && F.parseDump(u.raw).data; };
let seed = 1;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
/** Every setting some value of its range. */
function shuffle(params, d, skipKey = /^$/) {
  for (const p of params) {
    const v = shown(p, d);
    if (v.hidden || p.readOnly || skipKey.test(p.key)) continue;
    const { min, max } = paramRange(v);
    writeShown(d, p, v.options ? v.options[rnd(v.options.length)][0] : min + rnd(max - min + 1), ctx);
  }
  return d;
}

test('whole voices, performances and system settings with any values stay as they are sent', { skip }, () => {
  const u = unit();
  for (let i = 0; i < 12; i++) {
    const v = shuffle(V.params, V.init());
    u.send(V.sendAll.build(v, ctx), 150);
    same(read(u, [0x40, 0, 0]), v, `voice ${i}`);
    const p = P.init();
    p[F.REVERB] = i; p[F.VARIATION] = 2 * i; p[F.INSERTION] = 3 * i; [F.REVERB, F.VARIATION, F.INSERTION].forEach((t) => F.effectStart(p, t));
    shuffle(P.params, p, /^([rvi]type|q[pbn]|q[12xvid]|p\d(rn|ch|cm))$/);
    u.send(P.sendAll.build(p, ctx), 300);
    same(read(u, [0x10, 0, 0]), p, `performance ${i}`);
  }
  const s = read(u, [0, 0, 0]);
  shuffle(S.params, s, /^(di)$/);
  u.send(S.sendAll.build(s, ctx), 150);
  same(read(u, [0, 0, 0]), s);
});

test('live changes, one straight after the other: every one is taken', { skip }, () => {
  const u = unit(), go = (obj, a, part, skipKey) => {
    const d = read(u, a), was = Uint8Array.from(d), msgs = [];
    for (const p of obj.params) {
      const v = shown(p, d);
      if (v.hidden || p.readOnly || skipKey.test(p.key)) continue;
      const { min, max } = paramRange(v), value = v.options ? v.options[rnd(v.options.length)][0] : min + rnd(max - min + 1);
      if (writeShown(d, p, value, ctx)) msgs.push(...list(obj.sendParam(p, value, d, ctx)));
    }
    u.send(msgs.flat(), 200);
    assert.ok(msgs.length > 20);
    assert.notDeepEqual(d, was);
    same(read(u, a), d, `${obj.key} ${part}`);
  };
  for (const part of [0, 3]) { V.target.set(part); try { go(V, [0x40 | part, 0, 0], part, /^$/); } finally { V.target.set(0); } }
  go(P, [0x10, 0, 0], '', /^([rvi]type|q[pbno12]|p\d(ba|pr|rn|ch|cm))$/);
  go(S, [0, 0, 0], '', /^(di)$/);
});

test('names and value texts are those of the display', { skip: skip || (!existsSync(new URL('../re/yamaha/fs1r/sw_opv.json', import.meta.url)) && 'no recorded displays here') }, () => {
  // the displays of every value of every page, recorded from the OS; our words where we spell its short ones out
  const N = (s) => String(s).toLowerCase().replace(/[^a-z0-9.#%-]/g, '').replace(/^\+/, ''), WORDS = { frmt: 'formant', 's-dn': 'sawdown', 's-up': 'sawup', sh: 'samplehold', lpf24: 'lowpass24db', lpf18: 'lowpass18db', lpf12: 'lowpass12db', hpf: 'highpass', bpf: 'bandpass', bef: 'bandelimination', '--------': 'none', fng: 'fingered', ful: 'full', btm: 'bottom', frst: 'first', rdm: 'random', preins: 'beforeinsertion', postins: 'afterinsertion', '-0.0db': '0db', woo: '067hiwoo', no: '078yesno' };
  let n = 0; const bad = [];
  for (const file of ['opv', 'opvf', 'opn', 'voice', 'form', 'part', 'perf', 'fseq', 'sys']) for (const s of Object.values(JSON.parse(readFileSync(new URL(`../re/yamaha/fs1r/sw_${file}.json`, import.meta.url))))) {
    const c = s.a && s.t && F.parseChange([0xf0, 0x43, 0x10, 0x5e, ...s.a, 0, 0, 0xf7]);
    if (!c || /Name|CONTROL SRC|Part *=/.test(s.p)) continue; // the names; a bit of a mask each; the part with its Fseq's voice
    const [params, init] = { voice: [V.params, V.init], performance: [P.params, P.init], system: [S.params, S.init] }[c.kind], ps = params.filter((p) => c.at >= p.offset && c.at < p.offset + p.size);
    for (const [sent, value, text] of s.t) {
      if (c.at === F.op(0) + 2 && file === 'opv' && sent > 99) continue; // past the range of a ratio (99): the unit carries 100 over to the next coarse; the editor never sends it
      const base = init();
      if (file === 'opvf') base[c.at - ((c.at - 112) % 62) + 5] |= 64;
      if (/Freq Fin|F.Coarse/.test(s.p) && file !== 'opvf') { if (c.at === F.op(0) + 2) base[F.op(0) + 1] = 1; if (c.at === F.op(0) + 0x25) base[F.op(0) + 0x24] = 13; }
      const d = F.applyChange(base, { ...c, value }), raw = N(text.split('=').slice(1).join('=').split('~')[0]).replace(/^0*(\d+)-*(?=[a-z-]|$)/, (m, x) => (c.kind === 'system' ? x : m)), want = WORDS[raw] ?? raw;
      const mine = ps.map((p) => N(formatParam(shown(p, d), readParam(d, p))));
      n++;
      const near = /^\d+\.\d+$/.test(want) && mine.some((m) => /^[\d.]+(hz)?$/.test(m) && Math.abs(parseFloat(m) - want) < 1.5 * 10 ** -(want.length - want.indexOf('.') - 1)); // the OS cuts some frequencies and rounds others
      if (!near && !mine.some((m) => m === want || m.startsWith(want) || (m && want.startsWith(m)))) bad.push(`${file} ${s.p.slice(0, 27)} ${value}: ${want} / ${mine}`);
    }
  }
  assert.deepEqual(bad.slice(0, 12), [], `${bad.length} of ${n}`);
  assert.ok(n > 20000, String(n));
});

test('a DX7 voice: our conversion is the unit\'s own, in all 32 algorithms', { skip }, () => {
  const u = unit(), MAX = [99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 3, 3, 7, 3, 7, 99, 1, 31, 99, 14];
  for (let a = 0; a < 32; a++) {
    const v = new Uint8Array(156);
    for (let o = 0; o < 6; o++) MAX.forEach((m, i) => { v[o * 21 + i] = rnd(m + 1); });
    for (let i = 126; i < 134; i++) v[i] = rnd(100);
    v.set([a, rnd(8), rnd(2), rnd(100), rnd(100), rnd(100), rnd(100), rnd(2), rnd(6), rnd(8), rnd(49)], 134);
    for (let i = 0; i < 10; i++) v[145 + i] = 65 + rnd(26);
    v[155] = 63;
    const body = [1, 0x1b, ...v.subarray(0, 155)];
    u.send([0xf0, 0x43, 0, 0, ...body, tool.sum([...v.subarray(0, 155)]), 0xf7], 400);
    const got = read(u, [0x40, 0, 0]), mine = fromDx(v);
    for (let i = 0; i < F.VOICE_SIZE; i++) {
      const o = Math.floor((i - F.OPS) / F.OP_SIZE), k = (i - F.OPS) % F.OP_SIZE;
      if (i >= F.OPS && k === 2 && mine[F.op(o) + 5] & 64) { const f = (d) => d[F.op(o) + 1] * 128 + d[F.op(o) + 2]; assert.ok(Math.abs(f(got) - f(mine)) <= 2, `algorithm ${a + 1}: fixed frequency`); continue; } // the OS's table is a step off here and there
      if (i >= F.OPS && k === 1 && mine[F.op(o) + 5] & 64) continue;
      assert.equal(mine[i], got[i], `algorithm ${a + 1}, byte ${i.toString(16)} (${k.toString(16)})`);
    }
  }
});

test('memories: Store straight after Store, read back; choosing internal and preset sounds', { skip }, () => {
  const u = unit(), voices = [0, 1, 127].map((n) => [n, shuffle(V.params, F.setVoiceName(V.init(), `Mine ${n}`))]), perfs = [0, 1, 127].map((n) => [n, F.setPerfName(P.init(), `Set ${n}`)]);
  for (const [n, d] of voices) u.send(V.slots.store(0, n, ctx, d));
  for (const [n, d] of perfs) u.send(P.slots.store(0, n, ctx, d));
  u.m.ms(200);
  for (const [n, d] of voices) same(read(u, [0x51, 0, n]), d);
  for (const [n, d] of perfs) same(read(u, [0x11, 0, n]), d);
  const say = (m) => u.send(list(m).flat(), 500);
  say(V.slots.recall(0, 127, ctx)); same(read(u, [0x40, 0, 0]), voices[2][1]);
  for (const b of [1, 5, 11]) { say(V.slots.recall(b, 6, ctx)); assert.equal(F.voiceName(read(u, [0x40, 0, 0])), D.VOICE_NAMES[b - 1][6].trimEnd()); }
  say(P.slots.recall(0, 127, ctx)); assert.equal(F.perfName(read(u, [0x10, 0, 0])), 'Set 127');
  for (const b of [1, 2, 3]) { say(P.slots.recall(b, 9, ctx)); assert.equal(F.perfName(read(u, [0x10, 0, 0])), D.PERFORMANCE_NAMES[b - 1][9].trimEnd()); }
  say(S4.slots.recall(1, 10, ctx)); assert.equal(F.fseqName(read(u, [0x60, 0, 0])), D.FSEQ_NAMES[10].trimEnd());
});

test('sequences of every length go to the part and come back; an effect type\'s settings are read from the unit', { skip }, () => {
  const u = unit();
  u.change([0x10, 0, F.FSEQ_PART], 1);
  for (const k of [0, 1, 2, 3]) {
    const f = F.setFseqName(Q.fseqDemo(k), `Own ${k}`);
    u.send(S4.sendAll.build(f, ctx), 400);
    assert.deepEqual(F.fseqBytes(read(u, [0x60, 0, 0])), F.fseqBytes(f), `format ${k}`);
  }
  const perf = read(u, [0x10, 0, 0]);
  assert.deepEqual([perf[0x1e] * 128 + perf[0x1f], perf[0x18] * 128 + perf[0x19] > 4], [511, true]);
  u.change([0x10, 1, F.VARIATION & 127], 5, 200);
  const got = read(u, [0x10, 0, 0]);
  for (const [label, at, k] of D.VARIATIONS[5][1]) { const [min, max] = D.KINDS[k], v = F.isWide(at) ? got[at] * 128 + got[at + 1] : got[at]; assert.ok(v >= min && v <= max, `${label} ${v}`); }
});

test('parts that ask for more than 16 channels: what the editor sends instead leaves the unit working, live changes too', { skip }, () => {
  const u = unit(), C = [0, 5, 15, 16, 127], M = [0, 2, 14, 15, 127], alive = (n) => { u.change([0x10, 0, 0x10], n, 200); assert.equal(u.value([0x10, 0, 0x10]), n); };
  let unsafe = 0;
  for (let i = 0; i < 24 || (unsafe < 3 && i < 100); i++) { // 24 or more, until three of them would stop the unit
    const d = P.init();
    for (let p = 0; p < 4; p++) { d[F.part(p) + 4] = C[rnd(5)]; d[F.part(p) + 3] = M[rnd(5)]; }
    unsafe += F.stopsUnit(d);
    u.send(P.sendAll.build(d, ctx), 250);
    alive(20 + i);
  }
  assert.ok(unsafe > 2, String(unsafe));
  for (let i = 0; i < 40; i++) u.change([0x30 | rnd(4), 0, 3 + (i & 1)], (i & 1 ? C : M)[rnd(5)], 20);
  alive(99);
});

test('wrong addresses, short and broken messages do not stop the unit', { skip }, () => {
  const u = unit();
  for (let i = 0; i < 160; i++) {
    const h = [0, 0x10, 0x30, 0x31, 0x40, 0x43, 0x50, 0x60, 0x63, 0x64, 0x70, 0x7f, 0x12, 0x20][rnd(14)], a = [h, rnd(4) ? rnd(9) : rnd(128), rnd(128)];
    const m = rnd(3) ? F.change(ctx, a, rnd(16384)) : [0xf0, 0x43, 0x30, 0x5e, ...a, 0xf7];
    u.send(rnd(8) ? m : [...m.slice(0, 4 + rnd(4)), 0xf7], 5);
  }
  for (const n of [1, 40, 399]) u.send(F.dumpMsg(ctx, [0x10, 0, 0], new Uint8Array(n)), 50);
  const broken = F.dumpMsg(ctx, [0x40, 0, 0], V.init()); broken[30] ^= 1; u.send(broken, 200);
  u.m.ms(3500);
  const v = F.setVoiceName(V.init(), 'Alive');
  u.send(V.sendAll.build(v, ctx), 200);
  same(read(u, [0x40, 0, 0]), v);
});
