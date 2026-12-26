// The Roland VR-700 editor against the unit's own OS 1.08: the whole OS runs in tools/roland/vr700/machine.mjs, messages go in and out by MIDI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, intToAddr } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vr700.js';
import { headerCheck } from './helpers/roland-header-check.js';
import * as fw from '../js/devices/defs/roland-vr700-fw.js';

const tool = await import('../tools/roland/vr700/machine.mjs').catch(() => null);
const opts = { skip: tool?.have() ? false : 'needs re/roland/sn/img/vr700.img' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, B = T.BUILT, F = def.objects[0];
let unit = null;
const boot = () => (unit ??= tool.boot());
const num = (a) => intToAddr(a).reduce((v, x) => v * 256 + x, 0);
const readAll = (u, kind) => { const d = new Uint8Array(B[kind].size); for (const p of B[kind].parts) { const r = u.read(num(p.address), p.size); assert.equal(r.length, p.size, `${kind} ${p.row}`); d.set(r, p.offset); } return d; };
const sendAll = (u, kind, d) => { for (const m of T.writeParts(B[kind], d, 0x10)) u.send(m); };
/** The unit sets level, pan and coarse tune of an ensemble part by itself. */
const same = (got, want, text) => { const a = Uint8Array.from(got), b = Uint8Array.from(want); if (a.length === B.live.size) { a.fill(0, B.live.parts[0].size); b.fill(0, B.live.parts[0].size); } if (a.length === B.favorite.size) for (const e of [T.E1, T.E2]) for (const k of [6, 7, 8]) { a[e.offset + k] = 0; b[e.offset + k] = 0; } assert.deepEqual([...a], [...b], text); };

test('the unit answers the identity request and every request of the editor, with the sizes the pages use', opts, () => {
  const u = boot(), ids = u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]);
  assert.ok(ids.some((m) => def.identity(Uint8Array.from(m))), JSON.stringify(ids));
  for (const [r, kind] of [['Favorite being played', 'favorite'], ['System', 'system'], ['Controls', 'live']]) {
    const got = def.requests.find((x) => x.label === r).bytes(ctx).flatMap((m) => u.send(m)).filter((m) => def.recognise(Uint8Array.from(m)));
    assert.deepEqual(got.map((m) => parseDt1(Uint8Array.from(m), T.MODEL).data.length), B[kind].parts.map((p) => p.size)); assert.equal(def.fullDump.find((x) => x.request === r).expect, got.length);
  }
});

test('the lowest and the highest value of every setting is kept as sent; a value outside its bits becomes the first value of the table', opts, () => {
  const u = boot();
  for (const kind of Object.keys(B)) {
    const o = def.objects.find((x) => x.key === kind), before = readAll(u, kind);
    for (const end of ['min', 'max']) {
      const d = o.init();
      for (const p of o.params) if (p.address !== undefined && !p.get && p.fxParam === undefined && !(p.label === 'Type' && p.group === 'Effect')) writeParam(d, p, p.nibbles === 3 ? Math.min(255, p[end]) : p[end]);
      sendAll(u, kind, d); same(readAll(u, kind), T.safe(B[kind], d), `${kind} ${end}`);
    }
    sendAll(u, kind, before); same(readAll(u, kind), before, kind);
  }
  // the OS's own fault: the upper digit of a value of three digits is shifted by one bit and not by four, so 300 (1, 2, 12) becomes 44
  u.set(num(B.live.parts[0].address + 3), [1, 2, 12]); assert.deepEqual(u.read(num(B.live.parts[0].address + 3), 3), [0, 2, 12]);
  u.set(num(B.live.parts[0].address + 3), [0, 7, 8]);
  const click = F.params.find((p) => p.label === 'Key on click'), row = fw.ROWS.organ.find((r) => r[0] === 8);
  u.set(num(click.address), [100]); assert.equal(u.read(num(click.address), 1)[0], row[4]);
});

for (const [from, to] of [[0, 43], [43, 85]]) {
  test(`multi-effects ${from} to ${to - 1}: first and highest values are kept as sent`, opts, () => {
    const u = boot(), type = F.params.find((p) => p.group === 'Effect' && p.label === 'Type' && p.section === 'e1'), a = T.ENS[0], at = T.E1.offset;
    const check = (d, text) => { u.send(T.writeParts(B.favorite, d, 0x10)[3]); assert.deepEqual(u.read(num(a + 0x18), 0x8b), [...d.slice(at + 0x18, at + 0xa3)], text); };
    for (let t = from; t < to; t++) {
      const d = F.init();
      writeParam(d, type, t); type.after(d, t);
      u.send(type.send(t, ctx, d)); assert.deepEqual(u.read(num(a + 0x19), 0x8a), [...d.slice(at + 0x19, at + 0xa3)], `type ${t} chosen`);
      for (const p of F.params) if (p.fxParam !== undefined && p.section === 'e1') { const r = fw.MFX[t][3][p.fxParam]; if (r) writeParam(d, p, r[3]); } else if (p.fxAssign && p.section === 'e1') writeParam(d, p, p.dynamic(d).max);
      check(d, `type ${t} highest`);
    }
    u.send(type.send(0, ctx, F.init()));
  });
}

test('every value text of the effects is the one of the OS', opts, async () => {
  const { typeOf, textOf, tidy } = await import('../tools/roland/vr700/gen.mjs'), u = boot(), type = F.params.find((p) => p.group === 'Effect' && p.label === 'Type' && p.section === 'e1'), ps = F.params.filter((p) => p.fxParam !== undefined && p.section === 'e1');
  let n = 0;
  for (let t = 1; t < 85; t++) {
    const d = F.init(); writeParam(d, type, t); type.after(d, t);
    typeOf(u, t).params.forEach((x, i) => {
      if (x.name === '_') return;
      const q = ps[i].dynamic(d), show = (v) => (q.options ? q.options.find(([y]) => y === v)[1] : q.format ? q.format(v) : String(v));
      for (const v of new Set([q.min, (q.min + q.max) >> 1, q.max])) {
        const os = textOf(u, x.id, v), num = tidy(os), own = show(v); n++;
        if (x.raw === 'MUSICAL-NOTES' || /\x06/.test(os)) continue; // signs of notes on the display
        if (num) assert.equal(parseFloat(own.replace(/^\+/, '')), num.v, `${t} ${x.name} ${v}: ${os} ${own}`);
        else assert.equal(own.toUpperCase().replace(/[^A-Z0-9:]/g, '').replace(/^TRIANGLE$/, 'TRI').replace(/^SQUARE$/, 'SQR').replace(/^SINE$/, 'SIN').replace(/^RANDOM$/, 'RND').replace(/^(\d+)R$/, 'R$1').replace(/([LR])0/, '$1').replace(/(\D)0(\d)/g, '$1$2'), os.replace(/[^A-Z0-9:]/gi, '').toUpperCase().replace(/(\D)0(\d)/g, '$1$2'), `${t} ${x.name} ${v}`);
      }
    });
  }
  assert.ok(n > 2500, n);
});

for (const half of [0, 1]) {
  test(`favorites ${half ? '5-1 to 8-8' : '1-1 to 4-8'}: recalled by the editor's messages, all values known to it, and sent back as they are`, opts, () => {
    const u = boot(), tones = new Set();
    let last = null;
    for (let i = 32 * half; i < 32 * half + 32; i++) {
      u.midi(F.slots.recall(i >> 3, i & 7, ctx).flat());
      const d = readAll(u, 'favorite');
      same(T.safe(B.favorite, d), d, `favorite ${i}: the editor changes nothing`);
      for (const p of F.params) { const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }, v = readParam(d, p); assert.ok(q.hidden || (q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max), `${i} ${p.key} ${p.label} ${v}`); if (p.label === 'Tone' && p.group === 'Tone') tones.add(q.options.find(([x]) => x === v)[1]); }
      if (last && i % 4 === 0) { sendAll(u, 'favorite', last); same(readAll(u, 'favorite'), last, `favorite ${i - 1} sent over ${i}`); }
      last = d;
    }
    assert.ok(tones.size > 10 && ![...tones].some((s) => /^Bank/.test(s)), [...tones].join());
  });
}

test('a tone chosen here is taken by the unit; a drawbar moved at its MIDI IN comes back as a message the page takes', opts, () => {
  const u = boot(), tone = F.params.find((p) => p.label === 'Tone' && p.section === 'e2'), d = F.init();
  for (const t of [T.TONES[0], T.TONES[50], T.TONES.at(-1)]) { writeParam(d, tone, t[0]); u.send(tone.send(0, ctx, d)); assert.deepEqual(u.read(num(tone.address - 2), 3), [...d.slice(tone.offset - 2, tone.offset + 1)]); }
  const bar = F.params.find((p) => p.key === 'b_2'), before = readAll(u, 'favorite');
  const want = before[bar.offset] > 4 ? 0 : 127, out = u.midi([0xb0, 72, want]), msgs = []; let m = null;
  for (const v of out) { if (v === 0xf0) m = []; if (m && v < 0xf8) m.push(v); if (v === 0xf7 && m) { msgs.push(Uint8Array.from(m)); m = null; } }
  const next = msgs.reduce((x, y) => F.receive(y, x, ctx) ?? x, before);
  assert.equal(readParam(next, bar), want ? 8 : 0); assert.equal(u.read(num(bar.address), 1)[0], want ? 8 : 0);
});

/** What the OS writes to its sound chips while fn runs, by address: the last value. */
const chips = (u, fn) => { const m = new Map(), w = u.b.ioWrite; u.b.ioWrite = function (a, v, n) { if (a >>> 24 === 0x24) m.set(a >>> 0, v >>> 0); return w.call(this, a, v, n); }; try { fn(); } finally { delete u.b.ioWrite; } return m; };

test('not in the manual: the boosts behind the amp, its output level and ten reverb programs reach the sound chip; the chorus block does nothing', opts, () => {
  const u = boot(), at = (k) => num(F.params.find((p) => p.key === k).address), gain = (m, a) => (m.get(a) ?? 0) >>> 16;
  sendAll(u, 'favorite', F.init());
  // a peak filter: b0 (half), b1 / 2, b2, a1 / 2, a2 in 1.15; its gain at the middle is (b0 - b2) / (1 - a2)
  const s15 = (x) => ((x << 16) >> 16) / 32768;
  for (const [key, regs, hz] of [['o_45', [0x24014b14, 0x24014b0c, 0x24014b1c, 0x24014b24, 0x24014b2c], 1600], ['o_46', [0x24014b3c, 0x24014b44, 0x24014b4c, 0x24014b54, 0x24014b5c], 2100], ['o_47', [0x24014b6c, 0x24014b74, 0x24014b7c, 0x24014b84, 0x24014b8c], 2600]]) {
    const p = F.params.find((x) => x.key === key);
    for (const [v, text] of p.options) {
      u.set(at(key), [v === 64 ? 65 : 64]); const m = chips(u, () => u.set(at(key), [v], 1e7)), [b0, , b2, a1, a2] = regs.map((a) => s15(gain(m, a)));
      if (v === 64) { assert.deepEqual(regs.slice(1).map((a) => gain(m, a)), [0, 0, 0, 0]); continue; }
      assert.equal(Math.round(20 * Math.log10((2 * b0 - b2) / (1 + a2))), Number.parseInt(text, 10), `${key} ${v}`);
      assert.ok(Math.abs((Math.acos((2 * a1) / (2 * Math.sqrt(-a2))) * 44100) / (2 * Math.PI) - hz) < 25, `${key} ${hz}`);
    }
    u.set(at(key), [64]);
  }
  const levels = [59, 64, 69].map((v) => { u.set(at('o_48'), [v === 60 ? 61 : 60]); return gain(chips(u, () => u.set(at('o_48'), [v], 1e7)), 0x24014f84) / 0x8000; });
  assert.deepEqual(levels.map((x) => (20 * Math.log10(x / levels[1])).toFixed(1)), ['-2.6', '0.0', '1.5']);
  const programs = new Set(); for (let t = 0; t < 10; t++) { u.set(at('v_0'), [(t + 1) % 10], 4e7); programs.add(JSON.stringify([...chips(u, () => u.set(at('v_0'), [t], 4e7))].sort((a, b) => a[0] - b[0]))); }
  assert.equal(programs.size, 10);
  const from = u.b.snapshot(), chorus = (t) => { u.b.restore(from); return [...chips(u, () => u.set(0x10004000, [t, 127, 0, 0], 1e7))]; };
  for (let t = 1; t < 4; t++) assert.deepEqual(chorus(t), chorus(0), `chorus ${t}`);
  u.set(0x10004000, [0, 127, 0, 0]);
});

test('the sound controllers change the notes of an ensemble part', opts, () => {
  const u = boot(), d = F.init(), live = def.objects.find((x) => x.key === 'live'); d[T.E1.offset] = 1; d.set([87, 72, 0], T.E1.offset + 3); sendAll(u, 'favorite', d);
  u.b.run(4e7); const from = u.b.snapshot();
  const note = (key, v) => { u.b.restore(from); u.midi(live.params.find((p) => p.key === key).send(v, ctx)); return [...chips(u, () => { u.midi([0x93, 60, 100], 1e7); u.midi([0x83, 60, 0], 3e7); })]; };
  for (const [key, v] of [['t1_74', 0], ['t1_71', 127], ['t1_73', 127], ['t1_75', 0], ['t1_72', 0], ['t1_72', 127]]) { assert.deepEqual(note(key, 64), note(key, 64)); assert.notDeepEqual(note(key, v), note(key, 64), key); }
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', opts, async () => { const u = boot(); await headerCheck({ model: T.MODEL, obj: F, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] /* its OS does not look at the sum */, send: (m) => u.send(Array.from(m)) }); });
