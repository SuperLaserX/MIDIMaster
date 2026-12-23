// Arturia PolyBrute: the editor's messages and texts against the PolyBrute 12's own OS 3.1.1, run in tools/arturia/pb_emu.py.
// Skips without the update file or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/arturia-polybrute.js';
import * as X from '../js/devices/defs/arturia-polybrute-codec.js';
import * as P from '../js/devices/defs/arturia-polybrute-params.js';
import * as L from '../js/devices/defs/arturia-polybrute-live.js';
import { formatParam, writeParam, writeShown } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const FW = 'z:/firmwares/Arturia/PolyBrute/polybrute__3_1_1_1875.pbf';
const EMU = 'tools/arturia/pb_emu.py';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const same = (a, b, what = 'the same bytes') => {
  const [x, y] = [Array.from(a), Array.from(b)];
  const diff = y.flatMap((v, i) => (x[i] === v ? [] : [`${i}: ${x[i]} not ${v}`]));
  assert.ok(x.length === y.length && !diff.length, `${what}; ${x.length} bytes, ${diff.length} differ: ${diff.slice(0, 20).join(', ')}`);
};
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(311);
const obj = (k) => def.objects.find((o) => o.key === k);

/** The unit running its own program, and the api an editor page gets; what is sent goes to the second USB port. */
function unit() {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l));
  const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(r.error)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
  let item = null; let tail = Promise.resolve();
  const send = (raw, port = 'vst') => (tail = tail.then(async () => {
    const pause = def.gapAfter(Uint8Array.from(raw));
    const r = await call({ op: 'send', data: Array.from(raw), port, ms: item ? 4 : pause || 8, wait: item ? 1500 : 0 });
    for (const [cable, m] of r.out) { assert.ok(cable === 1 || m[0] !== 0xf0 || m[1] === 0x7e, 'answers on the second port'); item?.(Uint8Array.from(m)); }
    return r.out.map(([, m]) => m);
  }));
  const client = {
    hold: null, sendNow: (b) => { send(b); }, send,
    request: (bytes, { match, collect, complete }) => new Promise((resolve, reject) => {
      const got = []; let timer = null;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { item = null; reject(new Error(`no answer to ${bytes.slice(5)}`)); }, 20000); };
      const done = (r) => { clearTimeout(timer); item = null; resolve(r); };
      tail.then(() => {
        item = (raw) => { if (collect?.(null, raw)) { got.push(raw); if (complete(got)) done({ messages: got }); else arm(); } else if (match?.(null, raw)) done({ raw }); };
        arm(); send(bytes);
      });
    }),
  };
  const g = { connected: false, client, can: () => true, setBusy() {}, setSlotName() {}, error: (e) => { throw e; }, objectData: {} };
  const ctx = { channel: 0, data: {}, loaded: new Set(), names: {}, link: { key: 'usb', model: 12 } };
  const api = { g, ctx, data: X.initPreset(), send: (o) => { for (const m of list(o)) send(m); }, setData() {} };
  const all = async (o, port) => { const out = []; for (const m of list(o)) out.push(...await send(m, port)); return out; };
  return { api, g, ctx, call, send, all, idle: () => tail, close: () => proc.kill() };
}
let u = null;
before(() => { if (ok) u = unit(); });
after(() => { u?.close(); });
const body = async () => Uint8Array.from((await u.call({ op: 'play' })).body);
const words = (b) => Array.from({ length: b.length / 2 }, (_, i) => X.word(b, 2 * i));

/** A preset with values drawn at random, matrix and sequence too. */
function randomPreset(n) {
  const d = X.initPreset();
  for (const p of P.PARAMS) {
    if (p.hidden || p.key === 'category' || (p.cell && random() > 0.08)) continue;
    const v = { ...p, ...(p.dynamic?.(d, u.ctx) ?? {}) }; const o = v.options?.filter(([x]) => p.key[0] !== 'k' || x >= 0);
    writeParam(d, v, o ? o[Math.floor(random() * o.length)][0] : v.min + Math.floor(random() * (v.max - v.min + 1)));
  }
  X.putValue(d, 'Z', 0, 4096); X.putValue(d, 'C', 26, 5461); // not playing, or the unit moves values itself
  X.putValue(d, 'K', 10, 4096); // the 6-voice unit's own: the PolyBrute 12 sets it back
  for (let i = 0; i < 1024; i++) X.put(d, X.MOTION[0] + 2 * i, Math.floor(random() * 0x10000) - 0x8000);
  d[X.AT.category] = n % 11; obj('preset').setName(d, `Random ${n}`);
  return d;
}

test('the starting preset is the unit\'s own', opt, async () => {
  const r = await u.call({ op: 'init' });
  const d = X.initPreset();
  same(X.assemble(Uint8Array.from(r.header), Uint8Array.from(r.body), Uint8Array.from(r.sequence)).subarray(9, 62), d.subarray(9, 62), 'Init');
  same(Uint8Array.from(r.body).subarray(0, X.BODY), d.subarray(X.HEADER, X.SEQ_AT), 'its body');
  const now = await obj('preset').fetch(u.api).catch((e) => e); // reads stop after the last block that holds something
  same(now.subarray(X.HEADER), d.subarray(X.HEADER), 'the sound playing');
});

test('store, names, read: every byte comes back', opt, async () => {
  const p = obj('preset');
  assert.equal(await p.slots.fetchName(u.api, 2, 8), '(empty)');
  await assert.rejects(X.readPreset(u.g, 200).then((d) => { if (!d) throw new Error('empty'); }), /empty/);
  for (const n of [200, 767]) {
    const d = randomPreset(n);
    const answers = await u.all(p.slots.store(Math.floor(n / 96), n % 96, u.ctx, d)); // in the queue's pace, not waiting for answers
    assert.equal(answers.filter((m) => m[8] === 0x18).length, X.STORE_MESSAGES);
    const r = await X.readPreset(u.g, n);
    same(r.subarray(6, 61), d.subarray(6, 61), 'header'); same(r.subarray(X.HEADER), d.subarray(X.HEADER), `preset ${n}`);
    assert.equal(await p.slots.fetchName(u.api, Math.floor(n / 96), n % 96), `Random ${n}`);
  }
});

test('a preset in the sound playing, and program changes on the MIDI sockets', opt, async () => {
  const d = randomPreset(1);
  await X.writeAcked(u.g, X.M.store(X.PLAYING, d)); await u.all([[0xfe], [0xfe]]);
  const wrong = []; const got = words(await body());
  for (const p of P.PARAMS) for (const [g, i] of p.ids ?? []) if (!p.hidden && !p.cell && Math.abs(got[X.GROUPS[g][1] + i] - X.valueOf(d, g, i)) > 1) wrong.push(`${p.key}: ${got[X.GROUPS[g][1] + i]} not ${X.valueOf(d, g, i)}`);
  same(wrong, [], wrong.join('; '));
  const stored = await X.readPreset(u.g, 200);
  await u.all(obj('preset').slots.recall(2, 8, u.ctx), 'din'); await u.call({ op: 'send', data: [0xfe], port: 'din', ms: 300 });
  assert.equal(words(await body())[X.GROUPS.A[1] + 37], X.valueOf(stored, 'A', 37));
});

test('live changes: every parameter and the matrix', opt, async () => {
  const p = obj('preset'); const start = X.initPreset();
  await X.writeAcked(u.g, X.M.store(X.PLAYING, start));
  const d = X.initPreset(); const msgs = []; const used = new Set();
  const change = (q, v) => { writeShown(d, q, v, u.ctx); for (const [g, i] of (q.sent ? q.sent() : q.ids)) used.add(`${g}.${i}`); msgs.push(...list(p.sendParam(q, v, d, u.ctx))); };
  for (const q of P.PARAMS) {
    if (!q.ids || q.hidden || (q.cell && random() > 0.05) || q.key === 'z0' || q.key === 'c26') continue;
    const v = { ...q, ...(q.dynamic?.(d, u.ctx) ?? {}) }; const o = v.options?.filter(([x]) => x >= 0);
    change(q, o ? o[Math.floor(random() * o.length)][0] : v.min + Math.floor(random() * (v.max - v.min + 1)));
  }
  // a destination and a connection taken away again
  change(P.PARAMS.find((q) => q.key === 'c106ma'), -1);
  await u.call({ op: 'send', data: msgs, ms: 1 }); await u.call({ op: 'send', data: [0xfe], ms: 200 });
  const got = words(await body()); const wrong = [];
  for (const x of used) { const [g, i] = x.split('.'); const want = X.liveValue(g, X.valueOf(d, g, Number(i))); const is = got[X.GROUPS[g][1] + Number(i)]; if (is !== want) wrong.push(`${x}: ${is} not ${want}`); }
  assert.ok(used.size > 400, String(used.size)); assert.equal(wrong.length, 0, `${wrong.length} of ${used.size}: ${wrong.join('; ')}`);
});

test('controllers on the MIDI sockets, both ways round', opt, async () => {
  await X.writeAcked(u.g, X.M.store(X.PLAYING, X.initPreset()));
  await u.all([X.M.setting(0x3f, 1)]);
  const wrong = []; const p = obj('preset'); const ctx = { ...u.ctx, link: { key: 'din' } };
  for (const side of ['A', 'B']) for (const [cc, [g, i]] of Object.entries(L.CC)) {
    if (Number(cc) === 3) continue;
    const v = Math.floor(random() * 128); const d = X.initPreset(); X.putValue(d, 'C', 22, side === 'B' ? 0x7fff : 0); L.applyCc(d, Number(cc), v);
    const gg = g === 'A' ? side : g; const q = P.PARAMS.find((x) => x.ids?.length === 1 && x.ids[0][0] === gg && x.ids[0][1] === i);
    await u.call({ op: 'send', data: p.sendParam(q, 0, d, ctx), port: 'din', ms: 12 });
    const is = words(await body())[X.GROUPS[gg][1] + i]; const want = X.valueOf(d, gg, i);
    if (Math.abs(is - want) > 2) wrong.push(`CC ${cc} ${v} ${gg}${i}: ${is} not ${want}`);
  }
  await u.all([X.M.setting(0x3f, 0)]);
  assert.equal(wrong.length, 0, wrong.join('; '));
});

test('the display\'s own texts', opt, async () => {
  await X.writeAcked(u.g, X.M.store(X.PLAYING, X.initPreset()));
  const d = X.initPreset(); const items = []; const mine = [];
  for (const p of P.PARAMS) {
    if (p.section !== 'a' || p.hidden || p.control !== 'knob' || p.group === 'Without a control' || p.label === 'Tune') continue; // tunes: with the steps below
    const i = p.ids[0][1]; const view = { ...p, ...(p.dynamic?.(d, u.ctx) ?? {}) };
    for (let k = 0; k < 6; k++) { const v = Math.floor((view.min + Math.floor(random() * (view.max - view.min + 1))) / 4) * 4; items.push([i, v, []]); mine.push([p, formatParam(view, v)]); }
  }
  await u.call({ op: 'text', items: [[2, 0, []]] }); // the first drawing of the screen
  const { texts } = await u.call({ op: 'text', items });
  const plain = (s) => s.toLowerCase().replace(/\s*(st|semitones?)$/, '').replace(/\s/g, '');
  const wrong = texts.flatMap((t, i) => (t.some((x) => plain(x) === plain(mine[i][1])) ? [] : [`${mine[i][0].key} ${mine[i][0].label} ${items[i][1]}: unit "${t.slice(-2).join(' | ')}", editor "${mine[i][1]}"`]));
  console.log(`${texts.length} texts, ${wrong.length} differ`);
  assert.equal(wrong.length, 0, wrong.slice(0, 40).join('\n'));
});

test('steps of glide, LFO rates, tunes and the motion', opt, async () => {
  const items = []; const mine = [];
  const add = (type, v, t) => { items.push([type, v]); mine.push(t); };
  for (let k = 0; k < 60; k++) {
    const m = Math.floor(random() * 32768); const b = Math.floor(random() * 65535) - 32767;
    add(0, m, X.glideDiv(m)); [0, 2, 1].forEach((kind, j) => add(1 + j, m, X.lfoDiv(m, kind))); add(7, b, String(X.semitones(b, 12))); add(8, b, String(X.semitones(b, 24))); add(9, b, X.motionRate(b));
  }
  const { texts } = await u.call({ op: 'format', items });
  const plain = (s) => s.toLowerCase().replace(/^\+/, '').replace(/\s*(st|semitones?)$/, '').trim();
  const wrong = texts.flatMap((t, i) => (plain(t.split('\n').at(-1)) === plain(mine[i]) ? [] : [`${items[i]}: unit "${t}", editor "${mine[i]}"`]));
  assert.equal(wrong.length, 0, `${wrong.length} of ${texts.length}\n${wrong.slice(0, 30).join('\n')}`);
});

test('settings: every one written and read back', opt, async () => {
  // 38: the 6-voice unit's; the PolyBrute 12 holds FF there
  const own = (x) => { const y = Uint8Array.from(x); y[0x38] = 0; return y; };
  const s = obj('global'); const was = await s.fetch(u.api); same(own(was), P.initSettings(), 'the starting settings');
  const d = Uint8Array.from(was); for (const p of P.SETTING_PARAMS) if (p.offset !== 0x21 && !p.key.endsWith('_6')) d[p.offset] = p.options.at(-1)[0];
  await u.all(s.toSyx(d)); same(own(await s.fetch(u.api)), own(d));
  await u.all(s.toSyx(was)); same(own(await s.fetch(u.api)), own(was));
});

test('the unit says who it is on its first port', opt, async () => {
  const { out } = await u.call({ op: 'send', data: [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], port: 'usb', wait: 500 });
  assert.equal(out[0][0], 0); assert.ok(def.identity(Uint8Array.from(out[0][1])));
});
