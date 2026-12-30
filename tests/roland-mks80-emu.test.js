// The MKS-80 editor against the unit's own operating system (5.0, and 4.0 of the Rev 4), run in tools/roland/mks80/board.mjs:
// every value of every setting with the display's texts, whole sounds in and out, choices on the panel, and reading and
// storing through the app's own queue in real time. Skipped without the EPROM images.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Mks80, messages, present } from '../tools/roland/mks80/board.mjs';
import * as M from '../js/devices/defs/roland-mks80-data.js';
import def from '../js/devices/defs/roland-mks80.js';
import { paramRange, writeParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { step } from './helpers/random.js';

const [patch, tone] = def.objects, skip = (v) => (present(v) ? false : 'no EPROM image'), ctx0 = () => ({ channel: 0, loaded: new Set(), data: {} });
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : M.upTo(max - min + 1).map((i) => min + i); };
let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = (params, init) => { const d = init(); for (const p of params) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } return d; };
const memory = () => ({ tone: M.upTo(64).map(() => random(M.PARAMS, M.initTone)), patch: M.upTo(64).map(() => random(M.PATCH_PARAMS, M.initPatch)) });
/** The battery RAM's form: small settings as whole bytes, the patch from 28h on. */
const join = (w, plain, whole) => { const out = []; let i = 0; for (const n of whole) { while (out.length < n) out.push(w[i++]); out.push(w[i] | w[i + 1] << 4); i += 2; } while (out.length < plain) out.push(w[i++]); return out; };
const toneRecord = (d) => join(M.packTone(d), 36, [33, 34, 35]), patchRecord = (d) => join(M.packPatch(d), 19, [4, 5, 12, 13]).map((b, i) => (i === 1 ? b - 21 : b)); // the split point from the lowest key on
const ramOf = (mem) => { const ram = new Uint8Array(0x1000); for (let i = 0; i < 64; i++) { ram.set(toneRecord(mem.tone[i]), 64 * i); ram.set(patchRecord(mem.patch[i]), 64 * i + 0x28); } return ram; };
const same = (u, mem) => { const want = ramOf(mem); for (let i = 0; i < 64; i++) for (const [a, n] of [[0, 36], [0x28, 19]]) assert.deepEqual(u.ram.slice(64 * i + a, 64 * i + a + n), want.slice(64 * i + a, 64 * i + a + n), `place ${M.number(i)}`); };
/** The tone playing in a section, in the unit's working memory. */
const live = (u, g) => { const at = (g === 2 ? 0x15c : 0x5c); return [...u.work.slice(at, at + 36)]; };
const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

// how the display writes a value where the editor says more
const GLYPH = { Square: '<0>', Pulse: '<1>', Sawtooth: '<2>', Triangle: '<3>', 'Random (RND)': 'RND', 'Noise (NIS)': 'NIS', '1 \u2190 2': '1<7f>2', '1 \u2192 2': '1~2', 'DUAL': 'DUAL', 'SPL1 (split)': 'SPL1', 'SPL2 (two channels)': 'SPL2', 'WHOL (whole)': 'WHOL' };
const FOOT = { 32: '<5>', 16: '<6>', 8: '8', 4: '4', 2: '2' };
const shown = (p, v) => {
  if (!p.options) return String(v);
  const t = p.options.find(([o]) => o === v)[1], range = /^(\d+)' (.*)$/.exec(t);
  return GLYPH[t] ?? (range ? `${FOOT[range[1]]}${range[2]}` : t.replace(/^([A-G])#(\d)$/, '$1$2#')).replace('#', '<7>');
};

for (const v of ['5', '4']) test(`MKS-80 OS ${v}.0: every value of every setting, as the display writes it`, { skip: skip(v) }, () => {
  const u = new Mks80(v).boot(), ctx = ctx0(); u.choose(1, 1); u.run(300);
  tone.target.set(1); let d = random(M.PARAMS, M.initTone); u.send(tone.sendAll.build(d, ctx)); u.run(200); assert.deepEqual(live(u, 1), toneRecord(d));
  const read = (p) => { const l = u.lcd(), i = l.indexOf('<4>'); assert.ok(i > 0, `${p.key}: ${l}`); return { value: l.slice(i + 3).replace(/ /g, ''), label: l }; };
  for (const p of M.PARAMS) for (const x of values(p)) {
    d = d.slice(); writeParam(d, p, x); u.send(tone.sendParam(p, x, d, ctx)); u.run(18);
    const s = read(p); assert.equal(s.value, shown(p, x).replace(/ /g, ''), `${p.key} ${x}: ${s.label}`); assert.ok(s.label.startsWith(p.label.slice(0, 7).trimEnd()), `${p.label}: ${s.label}`);
    assert.deepEqual(live(u, 1), toneRecord(d), `${p.key} ${x}`);
  }
  u.send(patch.sendParam(M.PATCH_PARAMS[0], 0, Uint8Array.from(M.initPatch(), (b, i) => (i ? b : 0)), ctx)[0]); u.run(60);
  let q = Uint8Array.from(M.initPatch(), (b, i) => (i ? b : 0));
  for (const p of M.PATCH_PARAMS) { for (const x of values(p)) {
    q = q.slice(); writeParam(q, p, x); u.send(patch.sendParam(p, x, q, ctx)[0]); u.run(18);
    const s = read(p); assert.equal(s.value, shown(p, x).replace(/ /g, ''), `${p.key} ${x}: ${s.label}`); assert.ok(s.label.startsWith(p.label.slice(0, 5).trimEnd()), `${p.label}: ${s.label}`);
  } if (p.key === 'mode') { q[0] = 0; u.send(patch.sendParam(p, 0, q, ctx)[0]); u.run(60); } }
});

test('MKS-80: whole tones and patches in, choices on the panel out', { skip: skip('5') }, () => {
  const mem = memory(); mem.patch[9][0] = 0; mem.patch[20][0] = 1; const u = new Mks80('5', { ram: ramOf(mem) }).boot(), ctx = ctx0();
  for (const [b, n] of [[2, 2], [3, 5]]) {
    const i = 8 * b + n - 9; u.out.length = 0; u.choose(b, n); u.run(400); const out = messages(u.out).map((m) => Uint8Array.from(m)).slice(-5); assert.equal(out[0][2], M.OP.pgr);
    let p = patch.init(); const t = [tone.init(), tone.init()];
    for (const m of out) { p = patch.receive(m, p) ?? p; for (const g of [1, 2]) { tone.target.set(g); t[g - 1] = tone.receive(m, t[g - 1]) ?? t[g - 1]; } def.answer(m, ctx); }
    assert.deepEqual(p, mem.patch[i]); assert.deepEqual(t, [mem.tone[p[3]], mem.tone[p[15]]]); assert.deepEqual(ctx.data.performance, p); tone.target.set(1);
  }
  for (const g of [1, 2, 1, 2]) { tone.target.set(g); const d = random(M.PARAMS, M.initTone); u.send(tone.sendAll.build(d, ctx)); u.run(200); assert.deepEqual(live(u, g), toneRecord(d), `section ${g}`); }
  tone.target.set(1);
  // all settings one after another without a pause: none is lost
  { const d = random(M.PARAMS, M.initTone); for (const q of M.PARAMS) u.send(tone.sendParam(q, 0, d, ctx)); u.run(400); assert.deepEqual(live(u, 1), toneRecord(d)); }
  // turned on the panel: the editor follows
  u.out.length = 0; for (const k of ['PATCH', 'PARAM_UP', 'TONE', 'PARAM_UP', 'VALUE_UP', 'VALUE_DOWN']) u.press(k); const said = messages(u.out).filter((m) => m[2] === 0x36 && m[5] === 0x20); assert.ok(said.length); tone.target.set(said[0][6]); assert.ok(tone.receive(Uint8Array.from(said[0]), M.initTone())); tone.target.set(1);
});

// ------------------------------------------------------------------ the app's own queue and answers, in real time
class Port extends Emitter {
  constructor(u) {
    super(); this.u = u; this.out = {}; this.last = performance.now(); this.busy = 0;
    this.timer = setInterval(() => { const now = performance.now(); u.run(Math.min(200, now - this.last)); this.last = now; for (const m of this.take()) this.emit('sysex', Uint8Array.from(m)); }, 4);
  }
  take() { const o = this.u.out, end = o.lastIndexOf(0xf7) + 1; if (!end) return []; const m = messages(o.slice(0, end)); o.splice(0, end); return m.filter((x) => x[0] === 0xf0); }
  send(b, at) { const wait = (at ?? 0) - performance.now(); if (wait > 0) setTimeout(() => this.u.send(Array.from(b)), wait); else this.u.send(Array.from(b)); }
  stop() { clearInterval(this.timer); }
}
function app(u) {
  const t = new Port(u), ctx = ctx0(), client = new DeviceClient(t, { minGap: 10, timeout: 1000, bytesPerSecond: 3125 }), said = []; client.gapAfterFn = (b) => def.gapAfter(b, ctx);
  t.on('sysex', (raw) => { const a = def.answer(raw, ctx); if (a) t.send(a); });
  const send = (out) => { for (const m of list(out ?? [])) client.send(Uint8Array.from(m)).catch(() => {}); }, g = { ctx, client, transport: t, loadedKeys: ctx.loaded, objectData: ctx.data, emit() {}, setObjectData(k, d) { ctx.data[k] = Uint8Array.from(d); } };
  return { t, ctx, client, send, api: { g, ctx, send, toast: (x) => said.push(x) } };
}

test('MKS-80: the memory read, single sounds stored, refused by Protect; the edited sound stays', { skip: skip('5') }, async () => {
  const mem = memory(), u = new Mks80('5', { ram: ramOf(mem) }).boot(), x = app(u);
  try {
    const got = await def._test.readMemory(x.api); assert.deepEqual(got, mem);
    await patch.slots.play(x.api, 0, 10); const edit = random(M.PARAMS, M.initTone); x.send(tone.sendAll.build(edit, x.ctx)); await x.client.drain(); await new Promise((r) => setTimeout(r, 200)); assert.deepEqual(live(u, 1), toneRecord(edit));
    const written = new Set(); u.watch = (a) => written.add(a >> 8);
    x.send(tone.slots.store(0, 13, x.ctx, edit)); assert.equal(await tone.slots.stored(x.api), true); mem.tone[13] = edit; same(u, mem); assert.ok([...written].every((p) => p <= 3), 'pages after its own are left alone'); assert.deepEqual(live(u, 1), toneRecord(edit));
    const p = random(M.PATCH_PARAMS, M.initPatch), d = random(M.PARAMS, M.initTone); // two at once, the last page too
    x.send(def.tidySend([...patch.slots.store(0, 63, x.ctx, p), ...tone.slots.store(0, 0, x.ctx, d)].map((m) => Uint8Array.from(m)), x.ctx)); await patch.slots.stored(x.api); mem.patch[63] = p; mem.tone[0] = d; same(u, mem);
    await x.client.drain(); u.protect = true; x.send(tone.slots.store(0, 1, x.ctx, edit)); await assert.rejects(() => tone.slots.stored(x.api), /Protect switch to OFF/); u.protect = false; same(u, mem);
    await x.client.drain(); u.switches = 0b100101; await assert.rejects(() => def._test.readMemory(x.api, true), /MIDI Function to III/);
  } finally { x.t.stop(); x.client.dispose(); }
});

test('MKS-80: the whole memory back from the Branch Library, into an OS 4.0 unit', { skip: skip('4') }, async () => {
  const mem = memory(), pages = M.pagesOf(mem).map((b) => Uint8Array.from(M.datMsg(3, b))), u = new Mks80('4').boot(), x = app(u);
  try {
    const out = def.tidySend(pages.flatMap((m) => def.rewriteOnSend(m, x.ctx)), x.ctx);
    for (const m of out) { const w = def.awaitOnSend(m, x.ctx); let answer; await x.client.request(m, { timeout: w.timeout, match: (_m, raw) => { if (!w.answer(raw)) return false; answer = raw; return true; } }); assert.ok(w.ok(answer)); }
    same(u, mem); await new Promise((r) => setTimeout(r, 1200)); assert.deepEqual(await def._test.readMemory(x.api), mem);
  } finally { x.t.stop(); x.client.dispose(); }
});
