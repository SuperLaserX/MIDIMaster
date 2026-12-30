// The U-110 editor against the unit's own operating system (2.03, and 2.00) run in tools/roland/la/u110.mjs: every setting with the
// display's texts, tones and cards, whole patches, and reading and storing through the app's own queue in real time. Skipped without
// the images in re/roland/u110.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as U from '../js/devices/defs/roland-u110-data.js';
import def from '../js/devices/defs/roland-u110.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { step } from './helpers/random.js';

const RE = new URL('../re/roland/', import.meta.url), file = (n) => new URL(n, RE), WAVES = [0, 1, 2, 3].map((i) => `u110/wave${i}.bin`);
const cardFile = (n) => file(`cm32p/cards/sn-u110-${String(n).padStart(2, '0')}.bin`), skip = { skip: ![...WAVES, 'u110/U110v203.BIN', 'u110/U110v200.BIN'].every((n) => existsSync(file(n))) && 're/roland/u110 is missing' };
const connect = async (api) => api.g.setObjectData('performance', await def.objects[0].fetch(api));
const [patch, part, maps, system] = def.objects, T = def._test, TEMP = 0x2800, SETUP = 0x3c00, MAPS = 0x3000;
let boxes = null;
async function unit(v = '203', cards = []) {
  const M = await import('../tools/roland/la/u110.mjs'), load = (f) => new Uint8Array(readFileSync(f)); boxes ??= WAVES.map((n) => M.uncross(load(file(n))));
  return new M.U110({ rom: load(file(`u110/U110v${v}.BIN`)), waves: boxes, cards: cards.map((n) => M.uncross(load(cardFile(n)))) }).boot(6000);
}
const context = (deviceId = 15) => ({ deviceId, channel: 0, data: {}, loaded: new Set() });
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const few = (l, n = 20) => (l.length <= n ? l : [l[0], l[1], l[l.length >> 2], l[l.length >> 1], l.at(-2), l.at(-1)]);
let seed = 7; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = (o, not = []) => { const d = o.init(); for (const p of o.params) { const v = values(p); if (!not.includes(p.key)) writeParam(d, p, v[rnd(v.length)]); } return d; };
const same = (a, b, msg = 'the unit holds what the editor shows') => assert.deepEqual(Array.from(a), Array.from(b), msg);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const byKey = (o, k) => o.params.find((p) => p.key === k);
const sysexOf = (out) => { const r = []; let c = null; for (const b of out) { if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { r.push(Uint8Array.from(c)); c = null; } } return r; };
/** The display with an edit page open; the value blinks, so it is read until `ok`. */
function shown(m, page, item, p, ok) {
  m.ram[0x274b - 0x2100] = page; m.ram[0x274c - 0x2100 + page] = item; m.ram[0x2765 - 0x2100] = p; m.cpu.r[0x60] |= 0x80;
  let l = ''; for (let i = 0; i < 16; i++) { m.ms(i ? 45 : 30); l = m.lines().join('/').replace(/\x07/g, ' '); if (ok(l)) return true; }
  return l;
}
const PAGES = { media: [12, 0], tone: [12, 1], out: [12, 2], ch: [12, 3], pgm: [12, 4], map: [12, 5], lo: [12, 6], hi: [12, 7], level: [13, 0], velo: [13, 1], attack: [13, 2], release: [13, 3], cpLevel: [13, 4], coarse: [14, 0], fine: [14, 1], bend: [14, 2], detune: [14, 3], ppPitch: [14, 4], rate: [15, 0], autoDepth: [15, 1], autoDelay: [15, 2], autoRise: [15, 3], manDepth: [15, 4], manRise: [15, 5], cpLfo: [15, 6], ppLfo: [15, 7] };
const squash = (s) => s.replace(/[ ]/g, '');

for (const v of ['203', '200']) test(`U-110 OS ${v}: every part setting, as the display writes it`, skip, async () => {
  const m = await unit(v), ctx = context(); let d = random(patch, ['mode', ...U.PARTS.flatMap((p) => [`p${p}_media`, `p${p}_tone`])]); d[14] = 24;
  m.midi(patch.toSyx(d, ctx), { gap: 200, quiet: 300 }); same(m.bytes(TEMP, U.PATCH), d, 'the whole patch');
  for (const f of U.partParams) {
    if (f.key === 'media' || f.key === 'tone') continue;
    const n = rnd(6), p = byKey(patch, `p${n}_${f.key}`);
    for (const x of v === '203' ? few(values(p)) : few(values(p), 3).slice(-2)) {
      d = d.slice(); writeParam(d, p, x); m.midi([patch.sendParam(p, x, d, ctx)], { quiet: 15 }); same(m.bytes(TEMP, U.PATCH), d, `${p.key} ${x}`);
      const text = p.options ? p.options.find(([o]) => o === x)[1].replace(/ \(.*/, '').replace(/(?<=[A-G]#?)-1$/, '\x02') : formatParam(p, x);
      const want = squash(`PART${n + 1}`), label = squash(p.label).slice(0, 8), end = squash(`=${text}`);
      const l = shown(m, ...PAGES[f.key], n, (s) => { const q = squash(s); return q.includes(want) && q.toUpperCase().includes(label.toUpperCase()) && q.endsWith(end); }); assert.equal(l, true, `${p.label} ${text}: ${l}`);
    }
  }
  assert.deepEqual(m.out, []);
});

test('U-110: the 50 output modes, chorus and tremolo, the name', skip, async () => {
  const m = await unit(), ctx = context(), mode = byKey(patch, 'mode'); let d = U.initPatch(); m.midi(patch.toSyx(d, ctx), { gap: 200, quiet: 300 });
  for (const x of values(mode)) { d = d.slice(); writeParam(d, mode, x); m.midi([patch.sendParam(mode, x, d, ctx)], { quiet: 30 }); same(m.bytes(TEMP, U.PATCH), d); const words = `/${U.MODES[x].join(' ')}${x === 49 ? '' : ' '}`; const l = shown(m, 10, 0, 0, (s) => s.includes(words) && s.includes(`OUT#${String(x + 1).padStart(2)}`)); assert.equal(l, true, `${words}: ${l}`); }
  ['chRate', 'chDepth', 'trRate', 'trDepth'].forEach((k, i) => { const p = byKey(patch, k); for (const x of values(p)) { d = d.slice(); writeParam(d, p, x); m.midi([patch.sendParam(p, x, d, ctx)], { quiet: 15 }); same(m.bytes(TEMP, U.PATCH), d); const l = shown(m, 11, i, 0, (s) => squash(s).toUpperCase().endsWith(squash(`${p.label}=${x}`).toUpperCase())); assert.equal(l, true, `${k} ${x}: ${l}`); } });
  for (const text of ['Hello You!', U.NAME_CHARS.slice(60, 70), 'a']) { d = patch.nameField.set(d, text); m.midi([patch.nameField.send(d, ctx)], { quiet: 30 }); same(m.bytes(TEMP, U.PATCH), d); const l = shown(m, 9, 0, 0, (s) => s.includes(`NAME=${text}`)); assert.equal(l, true, l); }
});

test('U-110 tones: the unit names them as the lists do, internal and two cards', skip, async (t) => {
  const all = [8, 5].filter((n) => existsSync(cardFile(n))), m = await unit('203', all), ctx = context(); if (all.length < 2) t.diagnostic('cards missing');
  let d = U.initPatch(); const media = byKey(patch, 'p0_media'), tone = byKey(patch, 'p0_tone');
  for (const c of [0, ...all]) for (let n = 0; n < U.tonesOf(c).length; n++) {
    d = d.slice(); writeParam(d, media, c); writeParam(d, tone, n); m.midi([patch.sendParam(media, c, d, ctx), patch.sendParam(tone, n, d, ctx)], { gap: 35, quiet: 30 }); same(m.bytes(TEMP + 20, 2), [c, n]);
    const l = shown(m, 12, 1, 0, (s) => s.includes(U.toneLabel(c, n))); assert.equal(l, true, `${U.toneLabel(c, n)}: ${l}`);
  }
});

test('U-110: detune depth moves only tones of type Detune', skip, async () => {
  const m = await unit(), ctx = context();
  const pitches = (n, depth) => { const d = U.initPatch(); writeParam(d, byKey(patch, 'p0_tone'), n); writeParam(d, byKey(patch, 'p0_detune'), depth); m.midi(patch.toSyx(d, ctx), { gap: 200, quiet: 300 }); m.log = []; m.midi([[0x90, 60, 100]], { quiet: 120 }); const w = m.log.filter(([, r]) => r === 2 || r === 3 || r === 4 || r === 5).map(([, r, x]) => `${r}:${x}`); m.log = null; m.midi([[0x80, 60, 0], [0xb0, 120, 0]], { quiet: 1500 }); return [...new Set(w)].sort().join(' '); };
  for (const type of [0, 1, 2, 3, 4]) { const n = U.TONES.findIndex((x) => x[1] === type); (type === 2 ? assert.notEqual : assert.equal)(pitches(n, 0), pitches(n, 15), U.TYPES[type]); }
});

test('U-110: what the panel sends reaches the pages', skip, async () => {
  const { U110 } = await import('../tools/roland/la/u110.mjs'), m = await unit(), ctx = context(); let d = random(patch, ['mode']); for (const p of U.PARTS) d[U.partAt(p)] &= 0xe0;
  m.midi(patch.toSyx(d, ctx), { gap: 200, quiet: 300 }); let mine = U.initPatch();
  for (const [k, [page, item]] of Object.entries(PAGES)) { shown(m, page, item, 3, () => true); m.out = []; m.press(U110.PART); for (const x of sysexOf(m.out)) { mine = patch.receive(x, mine) ?? mine; } const p = byKey(patch, `p3_${k}`); assert.equal(readParam(mine, p), readParam(d, p), `${k}: ${sysexOf(m.out).length} messages`); }
  shown(m, 9, 0, 0, () => true); m.out = []; m.press(U110.PART); for (const x of sysexOf(m.out)) mine = patch.receive(x, mine) ?? mine; assert.equal(U.getName(mine), U.getName(d));
  shown(m, 21, 1, 0, () => true); m.out = []; m.press(U110.INC, 60, 1500); same(patch.fromSyx(sysexOf(m.out)), d, 'DUMP TEMP PATCH');
});

// ------------------------------------------------------------------ the app's own queue, in real time
class Port extends Emitter {
  constructor(u) {
    super(); this.u = u; this.input = {}; this.output = {}; this.last = performance.now(); u.out = []; u.nextIn = u.cpu.states;
    this.timer = setInterval(() => { const now = performance.now(); u.ms(Math.min(60, now - this.last)); this.last = now; const end = u.out.lastIndexOf(0xf7) + 1; if (end) for (const m of sysexOf(u.out.splice(0, end))) this.emit('sysex', m); }, 4);
  }
  put(b) { if (!this.u.inQ.length) this.u.nextIn = Math.max(this.u.nextIn, this.u.cpu.states); this.u.inQ.push(...b); }
  send(b, at) { const wait = (at ?? 0) - performance.now(); if (wait > 0) { this.waiting = (this.waiting ?? 0) + 1; setTimeout(() => { this.waiting--; this.put(b); }, wait); } else this.put(b); }
  stop() { clearInterval(this.timer); }
}
function app(u) {
  const t = new Port(u), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 3125 }), said = [];
  const g = { client, transport: t, loadedKeys: new Set(), objectData: {}, deviceId: 15, setSlotName() {}, emit() {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); }, get ctx() { return { channel: 0, deviceId: g.deviceId, data: g.objectData, loaded: g.loadedKeys, names: {}, settings: {} }; } };
  client.gapAfterFn = (b) => def.gapAfter(b, g.ctx); t.on('sysex', (raw) => def.answer(raw, g.ctx));
  const send = (out) => { for (const m of list(out)) client.send(Uint8Array.from(m)).catch(() => {}); };
  return { t, g, client, send, api: { g, get ctx() { return g.ctx; }, send, toast: (x) => said.push(x) }, settle: async (ms = 300) => { await client.drain(); while (t.waiting || u.inQ.length) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, ms)); } };
}
const place = (u, i) => u.store.slice(i * 128, i * 128 + 128);

test('U-110 through the app: connect on another Ctrl Channel, read, store with MEM. PROTECT on, setup and maps', skip, async () => {
  const u = await unit(); u.midi([U.setupMsg(15, Uint8Array.from(u.bytes(SETUP, 12), (v, i) => (i === 1 ? 6 : v)))], { quiet: 200 }); assert.equal(u.bytes(SETUP, 1)[0] & 1, 1, 'MEM. PROTECT is on from the factory');
  const x = app(u);
  try {
    await connect(x.api); assert.equal(x.g.deviceId, 6); same(x.g.objectData.system, u.bytes(SETUP, 12)); same(x.g.objectData.performance, u.bytes(TEMP, U.PATCH));
    const t0 = performance.now(), mem = await T.readMemory(x.api); assert.ok(performance.now() - t0 < 9000); mem.forEach((d, i) => same(d, place(u, i).slice(0, U.PATCH), `place ${i + 1}`));
    const before = u.store.slice(), d = random(patch), tail = place(u, 63).slice(U.PATCH); x.send(patch.slots.store(0, 63, x.g.ctx, d)); assert.equal(await patch.slots.stored(x.api), true); before.set(d, 63 * 128); same(u.store, before, 'only that place'); same(place(u, 63).slice(U.PATCH), tail);
    x.send(patch.slots.store(0, 0, x.g.ctx, d)); assert.equal(await patch.slots.stored(x.api), true); before.set(d, 0); same(u.store, before);
    // played twice and changed at once: nothing is lost while it loads the tones
    x.send(patch.sendAll.build(mem[3], x.g.ctx)); await patch.slots.play(x.api, 0, 9); const e = mem[9].slice(); for (const p of U.patchParams.filter((q) => q.section === 'part2' && !['p2_media'].includes(q.key))) { writeParam(e, p, values(p).at(-1)); x.send(patch.sendParam(p, 0, e, x.g.ctx)); } await x.settle(); same(u.bytes(TEMP, U.PATCH), e);
    T.setPart(4); const one = random(part, ['media']); x.send(part.sendAll.build(one, x.g.ctx)); await x.settle(); same(u.bytes(TEMP + U.partAt(4), 16), one); T.setPart(0);
    const all = random(maps); x.send(maps.sendAll.build(all, x.g.ctx)); await x.settle(); same(u.bytes(MAPS, U.MAPS), U.cleanMaps(all)); same(await maps.fetch(x.api), U.cleanMaps(all));
    const q = byKey(maps, 't1022'), c = U.cleanMaps(all); writeParam(c, q, 5); x.send(maps.sendParam(q, 5, c, x.g.ctx)); await x.settle(); same(u.bytes(MAPS, U.MAPS), c);
    // the setup, every value; the last change moves the Ctrl Channel
    let s = x.g.objectData.system.slice(); for (const p of system.params.filter((y) => y.key !== 'ctrl')) for (const v of few(values(p))) { s = s.slice(); writeParam(s, p, v); x.send(system.sendParam(p, v, s, x.g.ctx)); await x.settle(30); same(u.bytes(SETUP, 12), s, `${p.key} ${v}`); }
    const ctrl = byKey(system, 'ctrl'); writeParam(s, ctrl, 0); x.send(system.sendParam(ctrl, 0, s, x.g.ctx)); ctrl.after(s, 0); await x.settle(); assert.equal(x.g.deviceId, 0); same(await T.readSetup(x.api), s);
  } finally { x.t.stop(); x.client.dispose?.(); }
});

test('U-110 through the app: a whole dump goes back whole, into OS 2.00', skip, async () => {
  const u = await unit('200'), x = app(u);
  try {
    await connect(x.api); const mem = Array.from({ length: 64 }, () => random(patch)), all = random(maps), dump = [...mem.flatMap((d, i) => U.placeMsgs(2, i, d)), ...U.mapMsgs(2, all), U.setupMsg(2, system.init()), ...U.patchMsgs(2, mem[5])].map((m) => Uint8Array.from(m));
    const out = def.tidySend(dump.flatMap((m) => def.rewriteOnSend(m, x.g.ctx)), x.g.ctx); x.send(out); await x.settle(500);
    mem.forEach((d, i) => same(place(u, i).slice(0, U.PATCH), d, `place ${i + 1}`)); same(u.bytes(MAPS, U.MAPS), U.cleanMaps(all)); same(u.bytes(TEMP, U.PATCH), mem[5]); assert.equal(u.bytes(SETUP, 2)[1], 15);
    assert.ok(!u.lines().join().includes('Buffer'));
  } finally { x.t.stop(); x.client.dispose?.(); }
});

// What a user did before a block run: notes that still sound, a read of the memory, a patch played by its number. (A run of
// blocks alone to an idle unit hides work the unit does later; here it does none: the pauses of the editor hold.)
for (const v of ['203', '200']) test(`U-110 OS ${v} through the app: notes sounding, a read and a play, then a whole dump at once`, skip, async () => {
  const u = await unit(v), x = app(u), chord = Array.from({ length: 16 }, (_, i) => [40 + 2 * i, 100]).flat();
  try {
    await connect(x.api); const mem = Array.from({ length: 64 }, () => random(patch)), all = random(maps), dump = [...mem.flatMap((d, i) => U.placeMsgs(2, i, d)), ...U.mapMsgs(2, all), U.setupMsg(2, system.init()), ...U.patchMsgs(2, mem[5])].map((m) => Uint8Array.from(m));
    const out = def.tidySend(dump.flatMap((m) => def.rewriteOnSend(m, x.g.ctx)), x.g.ctx);
    x.t.put([0x90, ...chord]); await new Promise((r) => setTimeout(r, 100)); assert.ok(u.level.filter((l) => l).length >= 16, 'voices sound');
    await T.readMemory(x.api); await patch.slots.play(x.api, 0, 9); same(await T.readPatch(x.api), place(u, 9).slice(0, U.PATCH), 'the patch played by its number');
    x.t.put([0x90, ...chord]); x.send(out); x.t.put([0x80, ...chord]); await x.settle(500);
    mem.forEach((d, i) => same(place(u, i).slice(0, U.PATCH), d, `place ${i + 1}`)); same(u.bytes(MAPS, U.MAPS), U.cleanMaps(all)); same(u.bytes(TEMP, U.PATCH), mem[5]);
    assert.ok(!/Buffer|Error/i.test(u.lines().join()), u.lines().join('|'));
  } finally { x.t.stop(); x.client.dispose?.(); }
});
