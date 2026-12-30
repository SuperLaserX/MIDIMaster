// Waldorf RackAttack: the editor's messages and texts against the unit's own OS 1.03, run in tools/waldorf/ra_emu.py.
// Skips without the OS image or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { readProgram, sortOut, _test } from '../js/devices/defs/waldorf-rackattack.js';
import * as C from '../js/devices/defs/waldorf-rackattack-codec.js';
import * as P from '../js/devices/defs/waldorf-rackattack-params.js';
import { formatParam, paramRange, writeParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const DIR = 're/waldorf/ra/';
const EMU = 'tools/waldorf/ra_emu.py';
const TEXTS = `${DIR}texts.json`; // names, ranges and texts, made by the OS's own routines (re/waldorf/ra/scripts/export.py)
const FACTORY = `${DIR}prog.json`; // the messages of the factory set: a check only
const ok = fs.existsSync(`${DIR}ra103.bin`) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const [EDIT_AT, SETTINGS_AT] = [0x4ae0, 0x3d74]; // where the OS keeps the program playing and the settings
const { M, EDIT, BUFFER, soundAt } = C;
const { program, sound, global, unit: page } = _test;
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = 'the same bytes') => { const [x, y] = [Array.from(a), Array.from(b)]; const d = y.flatMap((v, i) => (x[i] === v ? [] : [`${i}: ${x[i]} not ${v}`])); assert.ok(x.length === y.length && !d.length, `${what}; ${x.length} bytes, ${d.length} differ: ${d.slice(0, 20).join(', ')}`); };
/** Step 128 counts only where a pattern is that long. */
const held = (a, b, what) => { const x = Uint8Array.from(a); if (!C.kept(x, Uint8Array.from(b))) same(x, b, what); };
let seed = 3;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const random = (params, d) => { for (const p of params) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const anySound = () => random(P.SOUND_PARAMS, C.initSound());
const anyProgram = (name) => { const d = random(P.PROGRAM_PARAMS, C.initProgram()); for (let n = 0; n < 24; n++) d.set(anySound(), soundAt(n)); program.nameField.set(d, name); return C.cleanProgram(d); };

/** A unit running its own program, and the api an editor page gets. */
function unit() {
  const waiting = []; const hear = new Set(); let left = []; let lost = 0; let tail = Promise.resolve();
  const proc = spawn('python', ['-I', EMU, `${DIR}ra103.bin`, ...(fs.existsSync(`${DIR}boot.pkl`) ? [`${DIR}boot.pkl`] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  lines.on('line', (l) => waiting.shift()?.(l));
  const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(`${r.error} ${r.fault}`)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
  function take(r) {
    lost = r.overruns ?? lost; left.push(...(r.out ?? [])); let from = -1; let end = 0; const msgs = [];
    left.forEach((x, i) => { if (x === 0xf0) from = i; else if (x === 0xf7 && from >= 0) { msgs.push(Uint8Array.from(left.slice(from, i + 1))); from = -1; end = i + 1; } });
    left = left.slice(end);
    for (const m of msgs) [...hear].forEach((f) => f(m));
    return msgs;
  }
  const one = async (m, ms) => take(await call({ op: 'send', data: Array.from(m), ms: ms ?? def.gapAfter(Uint8Array.from(m)) }));
  /** Sent at the editor's own pace. */
  const send = async (out, ms) => { const got = []; for (const m of list(out)) got.push(...await one(m, ms)); return got; };
  const run = async (ms) => take(await call({ op: 'run', ms }));
  const queue = (out) => { for (const m of list(out)) tail = tail.then(() => one(m)); return tail; };
  /** The unit's clock goes on while a page waits for an answer. */
  async function until(work) { let done = false; const p = work().finally(() => { done = true; }); p.catch(() => {}); while (!done) { await tail; if (hear.size) await run(50); else await new Promise((r) => { setTimeout(r, 1); }); } return p; }
  const request = (b, { match, timeout = 3000 }) => new Promise((resolve, reject) => {
    const t = setTimeout(() => { hear.delete(f); reject(new Error('no answer')); }, timeout * 8);
    const f = (raw) => { if (match(null, raw)) { clearTimeout(t); hear.delete(f); resolve({ raw }); } };
    hear.add(f); queue(b);
  });
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set() };
  const transport = { on: (_t, f) => { hear.add(f); return () => hear.delete(f); } };
  const api = { ctx, g: { ctx, transport, client: { request } }, send: queue, setData: () => {} };
  const mem = async (at, n) => (await call({ op: 'mem', at, n })).data;
  return { call, send, run, until, api, ctx, lost: () => lost, edit: () => mem(EDIT_AT, C.PROGRAM), settings: () => mem(SETTINGS_AT, 25), screen: async () => (await call({ op: 'run', ms: 1 })).screen.join('|'), close: () => { proc.stdin.end(); lines.close(); } };
}
let u;
before(async () => { if (ok) { u = unit(); await u.call({ op: 'boot' }); } });
after(() => u?.close());

test('names, ranges and every value\'s text are the unit\'s', { skip: !fs.existsSync(TEXTS) }, () => {
  const T = JSON.parse(fs.readFileSync(TEXTS)); let n = 0;
  const plain = (s) => String(s).toLowerCase().replace(/ \([\d.]+ k?hz\)/, '').replace(/(^|[^0-9.])0+(?=[0-9])/g, '$1').replace(/^\+(0 ?%?)$/, '$1').replace(/ (ct|st)$/, '').replace(/[\s.]+/g, '');
  const OWN = { // where the editor's words are not the display's: shortened there, or plainer here
    'breathcontrol': 'breath', 'footcontroller': 'footctr', 'global': 'glb', 'endless': 'inf', 'atonce': 'immediate', 'currentstep': 'current', 'triggersa,b,c': 'tra+b+c', 'triangle': 'tri',
    'off(4)': 'off', 'fingeredportamento': 'fporta', 'fingeredglissando': 'fgliss', 'glissando': 'gliss',
  };
  for (const [i, t] of T.sound.entries()) {
    const p = P.SOUND_PARAMS.find((x) => x.offset === i); if (!t.texts || p.hidden) continue;
    if ([0, 109, 123].includes(i)) continue; // labels: names here; length: steps here, bars there; steps: velocities
    const { min, max } = paramRange(p); assert.deepEqual([min, max], [t.min, t.max], p.label);
    for (let v = min; v <= max; v++) { const mine = plain(formatParam(p, v)); const its = plain(t.texts[v - t.min]); if (i === 92 && !v) continue; assert.ok(mine === its || OWN[mine] === its, `${p.label} ${v}: ${mine} / ${its}`); n++; }
  }
  T.effects.forEach((types, k) => types.forEach((t) => {
    const mine = P.FX_PARAMS[Object.keys(P.FX_PARAMS).find((x) => plain(x).replace('-', '') === plain(t.name).replace('-', ''))]; assert.ok(mine, t.name);
    for (const x of t.params) { const m = mine.find(([b]) => b === x.byte); assert.ok(m, `${t.name} ${x.name}`); assert.equal(m[2], x.def_, `${t.name} ${x.name}: start value`); if (x.texts) x.texts.forEach((s, v) => { if (v <= x.max) { const a = plain(formatParam({ ...m[3] }, v)); assert.ok(a === plain(s) || plain(s).startsWith(a.slice(0, 3)), `FX${k ? 3 : 1} ${t.name} ${x.name} ${v}: ${a} / ${s}`); n++; } }); }
  }));
  assert.ok(n > 8000, String(n));
});

test('start: identity, the starting program and sound', opt, async () => {
  assert.ok(def.identity((await u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 100))[0]));
  same(await u.edit(), C.initProgram(), 'the starting program');
  await u.send(M.command(u.ctx, C.INIT, EDIT), 400); same(await u.edit(), C.initProgram(), 'after the init command');
});

test('every value of a sound with its pattern, as the editor sends it', opt, async () => {
  page.pad = 13; const d = C.initProgram().slice(soundAt(13), soundAt(14)); let n = 0; const out = [];
  for (const p of P.SOUND_PARAMS.filter((x) => !x.readOnly)) {
    const { min, max } = paramRange(p);
    for (const v of new Set(p.offset >= C.STEPS_AT ? [min + rnd(max - min + 1)] : [max, min, min + rnd(max - min + 1)])) { if (writeParam(d, p, v)) out.push(sound.sendParam(p, v, d, u.ctx)); n++; }
    if (out.length > 24) { await u.send([out.splice(0).flat()], 60); same((await u.edit()).slice(soundAt(13), soundAt(14)), d, p.key); }
  }
  await u.send([out.flat()], 60); same((await u.edit()).slice(soundAt(13), soundAt(14)), d);
  assert.ok(n > 380); assert.equal(u.lost(), 0); page.pad = 0;
});

test('every value of a program: name, tempo, triggers, sounds table, effects with their start values', opt, async () => {
  const d = Uint8Array.from(await u.edit()); const out = [];
  for (const p of P.PROGRAM_PARAMS.filter((x) => !x.readOnly && !/\.step/.test(x.key) && x.section !== 'fx')) { const { min, max } = paramRange(p); for (const v of [max, min + rnd(max - min + 1)]) if (writeParam(d, p, v)) out.push(...list(program.sendParam(p, v, d, u.ctx))); }
  for (let i = 0; i < out.length; i += 30) await u.send([out.slice(i, i + 30).flat()], 40);
  const b = Uint8Array.from(d); program.nameField.set(d, 'Emu Kit 1'); await u.send([program.nameField.send(d, u.ctx, b).flat()], 60);
  same(await u.edit(), d);
  for (const f of [0, 2]) for (let t = 0; t < P.fxTypes(f).length; t++) {
    const type = P.PROGRAM_PARAMS.find((p) => p.key === `fx${f + 1}.type`); writeParam(d, type, t); await u.send([program.sendParam(type, t, d, u.ctx).flat()], 60);
    const all = P.PROGRAM_PARAMS.filter((p) => p.group === `FX${f + 1}` && p !== type && !p.dynamic?.(d)?.hidden);
    await u.send([all.flatMap((p) => { const { min, max } = paramRange(p); const v = min + rnd(max - min + 1); return writeParam(d, p, v) ? program.sendParam(p, v, d, u.ctx) : []; })], 60);
    same(await u.edit(), d, `FX${f + 1} ${P.fxTypes(f)[t]}`);
  }
  assert.equal(u.lost(), 0);
});

test('whole programs, stores and single stored sounds, at the editor\'s pace', opt, async () => {
  const { api, ctx } = u; page.pad = 5;
  const a = anyProgram('First'); const b = anyProgram('Second');
  await u.send(program.sendAll.build(a, ctx)); same(await u.edit(), a, 'sent to the edit buffer');
  same(await u.until(() => program.fetch(api)), a, 'read back'); same(await u.until(() => sound.fetch(api)), C.padOf(a, 5), 'a sound of it');
  await u.send([...program.slots.store(0, 30, ctx, b), ...program.slots.store(0, 31, ctx, a)]);
  assert.ok(await u.until(() => program.slots.stored(api, 0, 30, b))); assert.ok(await u.until(() => program.slots.stored(api, 0, 31, a)));
  held(await u.edit(), a, 'what plays is not touched');
  const s = anySound(); await u.send(sound.slots.store(30, 7, ctx, s)); assert.ok(await u.until(() => sound.slots.stored(api, 30, 7, s)));
  b.set(s, soundAt(7)); held(await u.until(() => program.slots.fetch(api, 0, 30)), b, 'the other sounds stay'); held(await u.edit(), b, 'opened');
  assert.equal(await u.until(() => program.slots.fetchName(api, 0, 31)), 'First'); assert.equal(await u.until(() => sound.slots.fetchName(api, 30, 7)), sound.name(s));
  await u.send(program.slots.recall(0, 31, ctx)); await u.run(100); held(await u.edit(), a, 'recalled');
  assert.equal(u.lost(), 0); page.pad = 0;
});

test('a step of the complete dump, sent back', opt, async () => {
  const step = def.fullDump.find((s) => s.label === 'Program P31'); const got = await u.send(step.bytes(u.ctx)); for (let i = 0; i < 80 && got.length < step.expect; i++) got.push(...await u.run(50));
  const results = [{ messages: got.filter(step.accept) }]; assert.equal(results[0].messages.length, 53); await def.afterFullDump({ results });
  const [x] = sortOut(results[0].messages); assert.equal(x.stored, 30);
  await u.send(results[0].messages.map((m) => [...m])); assert.ok(await u.until(() => program.slots.stored(u.api, 0, 30, x.program)));
});

test('settings: every value live, a dump of all, the device ID', opt, async () => {
  const g = global.decode((await u.send(global.request(u.ctx), 400)).find(global.match));
  const skip = new Set(['deviceId', 'send', 'txProgram', 'txClock', 'demo']);
  for (const p of P.SETTING_PARAMS.filter((x) => !x.readOnly && !skip.has(x.key))) { const { min, max } = paramRange(p); for (const v of new Set([max, min + rnd(max - min + 1)])) if (writeParam(g, p, v)) { await u.send([list(global.sendParam(p, v, g, u.ctx)).flat()], 60); same((await u.settings()).slice(1), g.slice(1, 25), `${p.key} ${v}`); } }
  const r = C.initSettings(); await u.send(global.sendAll.build(r, u.ctx), 400); same((await u.settings()).slice(1), r.slice(1, 25));
  const id = P.SETTING_PARAMS.find((p) => p.key === 'deviceId'); writeParam(r, id, 5); await u.send(global.sendParam(id, 5, r, u.ctx).flat(), 100);
  assert.equal((await u.send(M.askSettings({ deviceId: 5 }), 400)).length, 1); assert.equal((await u.send(M.askSettings({ deviceId: 6 }), 400)).length, 0);
  writeParam(r, id, 0); await u.send(global.sendParam(id, 0, r, u.ctx).flat(), 100);
});

test('the factory programs pass unchanged', { skip: !fs.existsSync(FACTORY) }, async () => {
  const msgs = JSON.parse(fs.readFileSync(FACTORY)).map((m) => Uint8Array.from(m)); const items = def.libraryItems(msgs);
  assert.equal(items.filter((i) => i.object === 'program').length, 50);
  for (const x of sortOut(msgs)) { const raw = new Uint8Array(C.PROGRAM); for (const r of x.msgs) { const m = C.parse(r); if (C.isDump(m)) raw.set(m.data, C.placeOf(m)); } for (let i = 0; i < 24; i++) if (raw[soundAt(i) + 37] === 50) raw[soundAt(i) + 37] = 49; same(x.program, raw, 'nothing else out of range'); }
  if (!ok) return;
  for (const n of [3, 44]) { await u.send(program.sendAll.build(items[n].data, u.ctx)); same(await u.edit(), items[n].data); }
});
