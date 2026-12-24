// The Waldorf M editor against the unit's own firmware 1.11: the display texts, names and ranges read out of it (re/waldorf/m/*.json, made
// with tools/waldorf/m_emu.py), its conversion of Microwave 1 sounds, and the editor at work on it in the emulator with the pauses the
// editor makes. The sound processor's program does not run there. Skips without the update or the work files (not in the repository).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { nameOf, PANEL_CC } from '../js/devices/defs/waldorf-m.js';
import * as X from '../js/devices/defs/waldorf-m-codec.js';
import * as P from '../js/devices/defs/waldorf-m-params.js';
import { soundFromMicrowave1 } from '../js/devices/defs/waldorf-m-translate.js';
import { demoSound, demoMulti, simulate } from '../js/devices/defs/waldorf-m-sim.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const [FW, WORK, EMU] = ['z:/firmwares/Waldorf/M_FW_1_11.zip', 're/waldorf/m/', 'tools/waldorf/m_emu.py'];
const files = ['sound.json', 'wt.json', 'globals.json', 'multi.json', 'cc.json', 'mw1in.json', 'mw1out.json'].every((f) => fs.existsSync(WORK + f));
const json = (f) => JSON.parse(fs.readFileSync(WORK + f, 'utf8'));
const opt = { skip: files ? false : 'no re/waldorf/m' };
const live = files && [FW, EMU, `${WORK}flash2.z`].every((f) => fs.existsSync(f)) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const liveOpt = { skip: live ? false : 'no firmware, flash image or emulator' };
const [S, U, G] = ['sound', 'multi', 'global'].map((k) => def.objects.find((o) => o.key === k));
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 8).join(', ')}`); };

/** The editor's text for a value without what it adds (a unit, a table's name, a rhythm). */
const plain = (p, v) => { const t = formatParam({ ...p, unit: undefined }, v); return /^(WT|PATTERN)$/.test(p.label) ? t.split(' ')[0] : p.label === 'Master Tune' ? `${t} Hz` : p.label === 'PH.SHIFT' ? t.replace('°', '') : t; };
const number = (t) => (/^[+-]?\d+$/.test(t) ? String(Number(t)) : t.replace(/ +/g, ' '));
function compare(p, u, texts) {
  const values = p.options ? p.options.map((o) => o[0]) : [p.min, p.max];
  same([Math.min(...values), Math.max(...values)], [u.lo, u.hi], `range of ${p.label}`);
  if (texts.length !== u.hi - u.lo + 1) return 0; // the wide ones: a few values were read, plain numbers
  texts.forEach((t, i) => assert.equal(number(plain(p, u.lo + i)), number(t.trim()), `${p.group} ${p.label} ${u.lo + i}`));
  return texts.length;
}

test('names, ranges and texts of the sounds, multis and settings are the unit\'s', opt, () => {
  const wt = json('wt.json'); let n = 0;
  for (const u of Object.values(json('sound.json'))) {
    const p = S.params.find((x) => x.id === u.i);
    assert.equal(p.label, u.name.trim()); const real = wt[u.i] ?? u; n += compare(p, real, real.texts); assert.equal(X.SOUND_LIMITS[u.i][2], real.init, `start of ${p.label}`);
  }
  for (const u of json('multi.json')) {
    if (!u.name) continue;
    const p = U.params.find((x) => x.part === 0 && X.PART_IDS[x.word] === u.p);
    assert.equal(p.label, u.name.trim()); assert.equal(u.at[0], 36 + 2 * p.word);
    n += compare(p, u, /AUXOUT|V.TOTAL/.test(u.name) ? [] : u.texts); // those two were read a moment too early
  }
  const { globals, numbers } = json('globals.json'); const seen = [];
  for (const [num, , sets, reads] of numbers) {
    if (num > 80 || !reads.length) { assert.ok(num > 80 || !X.GLOBAL_LIMITS[num]); continue; }
    const u = globals.find((g) => g.i === reads[0]); const p = G.params.find((x) => x.id === num); seen.push(num);
    assert.equal(!!p.readOnly, !sets.length, p.label);
    if (P.isTrim(num)) assert.ok(u.name.trim().endsWith(`Voice ${((num - (num < 60 ? 27 : 65)) % 8) + 1}`)); else assert.equal(p.label, u.name.trim());
    n += compare(p, u, u.texts);
  }
  same(seen, X.GLOBAL_NUMBERS); assert.ok(n > 12000, `${n} texts`);
});

test('the controllers of the panel', opt, () => {
  const { out } = json('cc.json');
  same([...PANEL_CC].map(([cc, { i }]) => `${cc}:${i}`).sort(), Object.entries(out).map(([i, [, cc]]) => `${cc}:${i}`).sort());
  const start = X.initSound(); // read with the start values
  for (const [i, [, cc, v]] of Object.entries(out)) { const { plus } = PANEL_CC.get(cc); if (![1, 2].includes(X.SOUND_LIMITS[i][1]) || plus) assert.ok(v - plus === X.val(start, Number(i)) || [28, 82, 83, 84, 57, 58].includes(Number(i)), `value ${i}`); }
});

test('Microwave 1 sounds become what the unit makes of them, but for its slips', opt, () => {
  const [given, made] = [json('mw1in.json'), json('mw1out.json')];
  made.forEach((raw, k) => {
    const [unit, ours, b] = [X.parse(Uint8Array.from(raw)).data, soundFromMicrowave1(Uint8Array.from(given[k])), given[k]];
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    for (let i = 0; i < X.VALUES; i++) {
      const [x, y] = [X.val(unit, i), X.val(ours, i)];
      if (i === 1 || i === 15) { const at = i === 1 ? 1 : 12; assert.equal(x, b[at] >> 4, 'halved'); assert.equal(y, b[at] >> 3); continue; }
      if (i === 141) { assert.equal(x, clamp(b[118] - 64, 0, 37), 'the amount over the source'); continue; }
      if (i === 143) { assert.equal(x, clamp(b[120] - 64, 0, 37)); continue; }
      if (i === 142 || i === 144) { assert.equal(x, 0); continue; }
      if ((i === 30 || i === 43) && b[23] === 55) { assert.equal(x, 31); assert.equal(y, 127); continue; }
      assert.equal(y, x, `sound ${k}, value ${i}`);
    }
  });
});

// ------------------------------------------------------------------ the unit at work
let proc, call;
before(async () => {
  if (!live) return;
  proc = spawn('python', ['-I', EMU, FW, `${WORK}flash2.z`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  const next = () => new Promise((ok) => { waiting.push(ok); });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  await next();
  call = (q) => { const r = next(); proc.stdin.write(`${JSON.stringify(q)}\n`); return r; };
});
after(() => proc?.kill());
const split = (bytes) => { const out = []; for (const b of bytes) { if (b >= 0x80 && b !== 0xf7) out.push([]); out.at(-1)?.push(b); } return out.map((m) => Uint8Array.from(m)); };

/** The editor's connection: messages go one after the other, each with the editor's own pause after it, no longer. */
function connect(port) {
  let line = Promise.resolve(); const toasts = [];
  const queue = (f) => { const r = line.then(f); line = r.catch(() => {}); return r; };
  const wire = (m) => (port === 'din' ? m.length / 3.125 : 0);
  const send = (m) => queue(() => call({ send: [Array.from(m)], port, ticks: Math.max(Math.ceil(def.gapAfter(m)), Math.ceil(wire(m)), 12) }));
  const ask = (bytes, { match, timeout }) => queue(async () => {
    let t = timeout; let sending = [Array.from(bytes)]; const got = []; // an answer may come in two calls
    while (t > 0) {
      const r = await call({ send: sending, port, ticks: t, replies: 1 }); sending = []; t -= Math.max(1, r.ms);
      got.push(...r[port]); const hit = split(got).find((x) => x.at(-1) === 0xf7 && match(null, x)); if (hit) { await call({ ticks: 12 }); return { raw: hit }; }
    }
    throw new Error(`timeout ${Array.from(bytes).map((b) => b.toString(16)).join(' ')}`);
  });
  const ctx = { channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = { ctx, client: { request: ask }, setBusy: () => {}, emit: () => {} };
  const api = { g, ctx, send: (o) => list(o).forEach(send), setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t) };
  return { api, toasts, send: api.send, idle: () => line };
}

test('Single mode over DIN MIDI: values, name, open, store and read back', { ...liveOpt, timeout: 400000 }, async () => {
  def._unit.part = 0; const { api, send, idle } = connect('din');
  let d = await S.fetch(api);
  // every value once, back to back, then the whole sound compared
  const x = X.initSound(); X.SOUND_LIMITS.forEach(([lo, hi], i) => X.putWord(x, X.soundAt(i), lo + ((i * 37) % (Math.min(hi - lo, 32767) + 1))));
  for (const p of S.params) if (p.id !== undefined) send(S.sendParam(p, X.val(x, p.id), x));
  d = await S.fetch(api); same(d.slice(X.NAME), x.slice(X.NAME), 'every value');
  S.setName(d, 'Twenty-five letters fit it'.slice(0, 25)); send(S.nameField.send(d)); same(await S.fetch(api), d, 'the edit buffer');
  const was = (await call({ ticks: 1 })).wrote;
  send(S.sendAll.build(demoSound(0, 3))); same(await S.fetch(api), demoSound(0, 3)); assert.equal((await call({ ticks: 1 })).wrote, was, 'nothing stored');
  send(S.slots.store(1, 120, api.ctx, d)); assert.equal(await S.slots.stored(api, 1, 120, d), true);
  assert.equal(await S.slots.fetchName(api, 1, 120), nameOf(d));
  same(await S.slots.fetch(api, 1, 120), d);
  // one that plays a user wavetable: the unit hears nothing while it loads it
  const w = demoSound(0, 5); X.putWord(w, X.soundAt(30), 96);
  send(S.slots.store(1, 119, api.ctx, w)); assert.equal(await S.slots.stored(api, 1, 119, w), true); same(await S.slots.fetch(api, 1, 119), w); same(await S.fetch(api), w);
  same(await S.slots.fetch(api, 1, 120), d); await idle();
  const q = await call({ send: [X.M.state()], ticks: 100, replies: 1 }); const m = X.parse(split(q.usb)[0]); same([m.bank, m.n], [1, 120], 'the unit shows its number');
});

test('settings over DIN MIDI: read, changed, not stored by the unit', { ...liveOpt, timeout: 200000 }, async () => {
  const { api, send } = connect('din');
  const d = await G.fetch(api); same(d, X.initGlobal(), 'the unit starts with these');
  const x = Uint8Array.from(d); for (const p of G.params) if (!p.readOnly && !P.isTrim(p.id) && ![6, 10, 11].includes(p.id)) X.putWord(x, 2 * p.id, X.GLOBAL_LIMITS[p.id][0]);
  const was = (await call({ ticks: 1 })).wrote;
  send(G.sendAll.build(x)); same(await G.fetch(api), x); send(G.sendAll.build(d)); same(await G.fetch(api), d); assert.equal((await call({ ticks: 3000 })).wrote, was);
});

test('Multi mode over USB: the parts\' sounds, live edits, a part\'s new sound, store and read back', { ...liveOpt, timeout: 400000 }, async () => {
  def._unit.part = 0; const { api, send, toasts } = connect('usb');
  await assert.rejects(U.fetch(api), /Single mode/); await U.actions[1].run(api); assert.equal(toasts.length, 0);
  let d = api.data; const set = (part, k, v) => { const p = U.params.find((x) => x.key === P.partKey(part, k)); writeParam(d, p, v); send(U.sendParam(p, v, d, api.ctx)); };
  for (let i = 0; i < 4; i++) { set(i, 1, i + 3); set(i, 0, 1); }
  set(1, 2, 1); set(1, 3, 121); set(1, 13, -20); same(await U.fetch(api), d);
  S.target.set('2'); const s = await S.fetch(api); assert.equal(X.val(s, 125), X.val(await def.objects[0].slots.fetch(api, 1, 120), 125), 'the sound stored in the test before');
  const p = S.params.find((x) => x.id === 69); send(S.sendParam(p, 11, s)); assert.equal(X.val(await S.fetch(api), 69), 11);
  U.setName(d, 'A multi'); send(U.slots.store(0, 126, api.ctx, d)); assert.equal(await U.slots.stored(api, 0, 126, d), true);
  same(await U.slots.fetch(api, 0, 126), d); same(await U.fetch(api), d); same((await U.fetch(api)).slice(0, X.NAME), d.slice(0, X.NAME));
  const y = demoMulti(3); send(U.sendAll.build(y, api.ctx)); same((await U.fetch(api)).slice(X.NAME), y.slice(X.NAME));
  send(S.slots.store(1, 121, api.ctx, s)); assert.equal(await S.slots.stored(api, 1, 121, s), false); assert.match(toasts.at(-1), /Single mode only/);
  await S.actions[1].run(api); assert.equal(S.target.value(), 0); await S.fetch(api);
});

test('the demo unit answers as the program does', liveOpt, async () => {
  const sim = simulate(); const { M } = X;
  const kinds = [M.state(), M.paramReq(0, 69), M.soundReq(0, 0), M.soundReq(1, 5), M.multiReq(null), M.partReq(0, 1), M.globalReq(4), M.globalReq(27), [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]];
  for (const m of kinds) {
    const [unit, ours] = [split((await call({ send: [m], ticks: 900, replies: 1 })).usb), (sim.handle(Uint8Array.from(m)) || [])];
    same(unit.map((b) => `${b[4]} ${b.length}`), ours.map((b) => `${b[4]} ${b.length}`), `answer to ${m[4].toString(16)}`);
    await call({ ticks: 200 });
  }
});
