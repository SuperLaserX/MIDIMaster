// Arturia MicroFreak: the editor's messages and texts against the unit's own OS 5.0.0, run in tools/arturia/mf_emu.py.
// Skips without the update file or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/arturia-microfreak.js';
import * as X from '../js/devices/defs/arturia-microfreak-codec.js';
import * as P from '../js/devices/defs/arturia-microfreak-params.js';
import { formatParam } from '../js/core/model/memmap.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';
import { rng } from '../js/devices/generic/generator.js';

const FW = 'z:/firmwares/Arturia/MicroFreak/MicroFreak_Firmware_Update_5_0_0_2084.mff';
const EMU = 'tools/arturia/mf_emu.py';
const WORK = 're/tmp/arturia';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && fs.existsSync(WORK) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const same = (a, b, what = 'the same bytes') => {
  const [x, y] = [Array.from(a), Array.from(b)];
  const diff = y.flatMap((v, i) => (x[i] === v ? [] : [`${i}: ${x[i]} not ${v}`]));
  assert.ok(x.length === y.length && !diff.length, `${what}; ${x.length} bytes, ${diff.length} differ: ${diff.slice(0, 20).join(', ')}`);
};
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(500);
const obj = (k) => def.objects.find((o) => o.key === k);

/** The unit running its own program, and the api an editor page gets. */
function unit() {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, FW, `${WORK}/mf2.snap`], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l));
  const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(r.error)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
  let item = null;
  let tail = Promise.resolve();
  // the pause after a message as the editor makes it: the time the unit needs for its flash
  const send = (raw, port = 'usb') => (tail = tail.then(async () => {
    const pause = def.gapAfter(Uint8Array.from(raw));
    const r = await call({ op: 'send', data: Array.from(raw), port, ticks: pause || 8, wait: item ? 1500 : 0 });
    for (const m of r.out) item?.(Uint8Array.from(m));
    return r.out;
  }));
  const client = {
    hold: null, sendNow: (b) => { send(b); }, send,
    request: (bytes, { match, collect, complete }) => new Promise((resolve, reject) => {
      const got = [];
      let timer = null;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { item = null; reject(new Error(`no answer to ${bytes.slice(5)}`)); }, 20000); };
      const done = (r) => { clearTimeout(timer); item = null; resolve(r); };
      tail.then(() => {
        item = (raw) => { if (collect?.(null, raw)) { got.push(raw); if (complete(got)) done({ messages: got }); else arm(); } else if (match?.(null, raw)) done({ raw }); };
        arm(); send(bytes);
      });
    }),
  };
  const g = { connected: false, client, can: () => true, setBusy() {}, setSlotName() {}, error: (e) => { throw e; }, objectData: {} };
  const ctx = { channel: 0, data: {}, loaded: new Set(), names: {} };
  const api = { g, ctx, data: X.initPreset(), send: (o) => { for (const m of list(o)) send(m); }, setData() {} };
  return { api, g, ctx, call, send, all: async (o, port) => { const out = []; for (const m of list(o)) out.push(...await send(m, port)); return out; }, idle: () => tail, close: () => proc.kill() };
}
let u = null;
before(() => { if (ok) u = unit(); });
after(() => { u?.close(); });

/** A preset with every value drawn at random, both patterns full. */
function randomPreset(n) {
  const d = X.initPreset();
  for (const p of P.PRESET) {
    if (p.hidden || p.id === 9 || p.key === 'category') continue;
    const v = p.options ? p.options[Math.floor(random() * p.options.length)][0] : p.min + Math.floor(random() * (p.max - p.min + 1));
    if (p.set) p.set(d, v); else { d[p.offset] = v & 255; if (p.size === 2) d[p.offset + 1] = (v >> 8) & 255; }
  }
  d[X.AT.category] = n % 12; obj('preset').setName(d, `Random ${n}`);
  return d;
}

test('the unit says who it is; DIN is heard and not answered', opt, async () => {
  const { raw } = await u.g.client.request([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { match: (_m, r) => r[1] === 0x7e });
  assert.ok(def.identity(raw));
  // on DIN the question is taken, the answer goes to USB: the emulator sees both ports' output, the second is empty
  const { out } = await u.call({ op: 'send', data: X.M.header(3), port: 'din', wait: 800 }); assert.equal(out.length, 1);
  await u.all([X.M.set(0x101, 0x2345)], 'din');
  assert.equal((await u.call({ op: 'value', ids: [0x101] })).values[0], 0x2345);
});

test('store, read, play: every byte and every value as the unit holds them', opt, async () => {
  const p = obj('preset');
  for (const n of [200, 511]) {
    const d = randomPreset(n);
    const answers = await u.all(p.slots.store(n >> 7, n & 127, u.ctx, d));
    assert.ok(answers.filter((m) => m[8] === 0x18).length > 140);
    const r = await p.slots.fetch(u.api, n >> 7, n & 127);
    await u.idle();
    same(r.subarray(X.HEADER), d.subarray(X.HEADER), `preset ${n}`);
    assert.equal(p.name(r), `Random ${n}`); assert.equal(r[X.AT.category], n % 12);
    assert.equal(await p.slots.fetchName(u.api, n >> 7, n & 127), `Random ${n}`);
    const ids = P.LIVE.filter((id) => id !== 9 && id !== 0x406); // the sample is found by its mark; Spice starts at 0 with the arpeggiator or sequencer
    const { values } = await u.call({ op: 'value', ids });
    ids.forEach((id, i) => assert.equal(values[i] & 0xffff, X.valueOf(d, id), `${P.targetName(id)} after Play`));
  }
});

test('live changes: every value lands on the step or knob position chosen', opt, async () => {
  const d = randomPreset(1);
  const wrong = [];
  const p = obj('preset');
  await u.all(p.sendAll.build(d)); // 8 ms apart, with the pauses of gapAfter
  await u.call({ op: 'send', data: [0xfe], ticks: 200 });
  const { values } = await u.call({ op: 'value', ids: P.LIVE });
  P.LIVE.forEach((id, i) => {
    const want = P.liveOf(d, id);
    if (want !== null && id !== 9 && values[i] !== want) wrong.push(`${P.targetName(id)}: ${values[i]} not ${want}`);
  });
  assert.equal(wrong.length, 0, wrong.join('; '));
  const now = await p.fetch({ ...u.api, data: d });
  P.LIVE.forEach((id, i) => assert.equal((X.valueOf(now, id) << 16) >> 16, values[i], `read ${P.targetName(id)}`));
});

// shown by the unit's menus in their own way (steps and units read from the menu tables, docs), not by this routine
const MENU = new Set([0x007, 0x305, 0x702, 0x703, 0x704, 0x705, 0x706, 0x707, 0x708, 0x709, 0x70a, 0x1200, 0x1202, 0x1301]);
test('the display\'s own texts', opt, async () => {
  const d = X.initPreset();
  const items = [];
  const mine = [];
  for (const p of P.PRESET) {
    if (p.id === undefined || p.hidden || p.id < 6 || p.id === 9 || p.assign !== undefined || MENU.has(p.id)) continue;
    const view = { ...p, ...(p.dynamic?.(d, {}) ?? {}), hidden: false };
    const n = X.PARAM.get(p.id).type;
    const vs = p.options ? p.options.map((o) => o[0]) : Array.from({ length: 9 }, () => p.min + Math.floor(random() * (p.max - p.min + 1)));
    for (const v of vs) {
      const raw = p.options ? X.rawOf(v, n) : p.id === 0x705 ? v << 5 : v;
      if (p.id === 0x101 && raw > 32500) continue; // above 25.5 kHz the display's number wraps
      items.push([p.id, raw, [[0x200, X.valueOf(d, 0x200)], [0x304, X.valueOf(d, 0x304)]]]); mine.push([p, formatParam(view, v)]);
    }
  }
  for (let type = 0; type < 23; type++) for (const id of [1, 3, 5]) for (let k = 0; k < 6 && !((type === 2 || type === 10) && id === 1); k++) { const v = Math.floor(random() * 0x8000); items.push([id, v, [[0, X.rawOf(type, 22)]]]); mine.push([{ key: `osc ${type}.${id}` }, X.oscText(type, id, v)]); }
  const { texts } = await u.call({ op: 'text', items });
  for (const type of [2, 10]) { // these two take their names from the oscillator loaded
    await u.all([X.M.set(0, X.liveValue(X.rawOf(type, 22))), [0xfe], [0xfe]]);
    const list = Array.from({ length: 24 }, () => Math.floor(random() * 0x8000));
    texts.push(...(await u.call({ op: 'text', items: list.map((v) => [1, v, []]) })).texts);
    for (const v of list) { items.push([1, v]); mine.push([{ key: `osc ${type}.1` }, X.oscText(type, 1, v)]); }
  }
  const plain = (s) => s.toLowerCase().replace(/^\+/, '').replace(/\s*(st|semitones?)$/, '').trim();
  const wrong = texts.flatMap((t, i) => (plain(t) === plain(mine[i][1]) ? [] : [`${mine[i][0].key} ${items[i][1]}: unit "${t}", editor "${mine[i][1]}"`]));
  console.log(`${texts.length} texts, ${wrong.length} differ`);
  assert.equal(wrong.length, 0, wrong.slice(0, 40).join('\n'));
});

test('settings: every one written and read back', opt, async () => {
  const s = obj('global');
  const was = await s.fetch(u.api);
  const d = Uint8Array.from(was);
  for (const p of P.SETTING_PARAMS) if (p.offset !== 0x20) d[p.offset] = p.options ? p.options.at(-1)[0] : p.max;
  await u.all(s.toSyx(d, u.ctx));
  same(await s.fetch(u.api), d);
  await u.all(s.toSyx(was, u.ctx));
  same(await s.fetch(u.api), was);
});

test('wavetables: sent and read, a factory one read', opt, async () => {
  const hook = wavetableHook(def);
  const first = await hook.read(u.g, 0);
  assert.equal(first.frames.length, 32); assert.ok(first.name.length > 1);
  const t = fitTable({ name: 'Harmonics 1', frameLength: 256, frames: generate('harmonics', { from: 1, to: 30 }, { frames: 32, frameLength: 256 }) }, hook).table;
  await hook.send(u.g, t, 5);
  const r = await hook.read(u.g, 5);
  assert.equal(r.name, 'Harmonics 1');
  r.frames.forEach((f, i) => f.forEach((v, k) => assert.ok(Math.abs(v - t.frames[i][k]) < 1 / 16384)));
});
