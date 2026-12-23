// The Pulse 2 editor against the unit's own OS 1.20, run in tools/waldorf/p2_emu.py. Skips without the update, unpacked
// into re/waldorf/pulse2/os, or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { COUNT, kindOf, msg, decodeSound, decodeSettings, readPlaces } from '../js/devices/defs/waldorf-pulse2.js';
import { PARAMS, SETTINGS, RANGES, clean, initSound, initSettings } from '../js/devices/defs/waldorf-pulse2-params.js';
import { fromPulse, osConversion } from '../js/devices/defs/waldorf-pulse2-translate.js';
import { RHYTHMS } from '../js/devices/defs/waldorf-pulse-common.js';
import pulse from '../js/devices/defs/waldorf-pulse.js';
import { writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const FW = 're/waldorf/pulse2/os/pulse2v120.mid';
const EMU = 'tools/waldorf/p2_emu.py';
const FACTORY = 're/waldorf/pulse2/snd/Pulse 2 Factory/Pulse 2 factory 09.09.13.sysex';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const [sound, global] = def.objects;
const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set() };
let u;

const split = (bytes) => { const out = []; for (const b of bytes) { if (b >= 0x80 && b !== 0xf7) out.push([]); out.at(-1)?.push(b); } return out; };
const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]).map((x) => Array.from(x));
function unit() {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  const call = async (q) => { const r = await new Promise((res) => { waiting.push(res); proc.stdin.write(`${JSON.stringify(q)}\n`); }); if (r.error) throw new Error(r.error); return r; };
  let lost = 0;
  /** Messages with the editor's own pauses; what comes back on the DIN and the USB side, which must be the same. */
  const send = async (m, port = 'din', ticks = 0) => {
    const out = { din: [], usb: [] };
    for (const x of list(m)) {
      const r = await call({ op: 'send', data: [x], port, ticks: Math.max(x[0] === 0xf0 ? def.minGap : 5, def.gapAfter(x), ticks) });
      out.din.push(...r.din); out.usb.push(...r.usb); lost += r.lost;
    }
    return out;
  };
  const ask = async (m, port = 'din', ticks = 60) => { const r = await send(m, port, ticks); assert.deepEqual(r.din, r.usb); return split(r.din); };
  return { call, send, ask, state: () => call({ op: 'state' }), lost: () => { const n = lost; lost = 0; return n; }, close: () => proc.kill() };
}
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (params = PARAMS, d = initSound()) => { for (const p of params) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } if (params === PARAMS) sound.nameField.set(d, `SOUND ${rnd(10000)}`); return d; };
/** The editor's api on the emulated unit. */
const api = () => {
  const hear = new Set(); let chain = Promise.resolve();
  return { ctx, g: { transport: { on: (_t, f) => { hear.add(f); return () => hear.delete(f); } } },
    send: (m) => { chain = chain.then(async () => { for (const r of split((await u.send(m, 'din', 60)).din)) hear.forEach((f) => f(Uint8Array.from(r))); }); } };
};

before(async () => { if (ok) { u = unit(); await u.call({ op: 'tick', ticks: 1500 }); await u.send([]); } });
after(() => u?.close());

test('identity, version and the start sound', opt, async () => {
  for (const port of ['din', 'usb']) assert.ok(def.identity((await u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], port))[0]), port);
  assert.equal(kindOf((await u.ask(msg.askVersion()))[0]), 0x1a);
  assert.deepEqual((await u.state()).edit, [...initSound()]);
  const g = decodeSettings((await u.ask(msg.askSettings()))[0]); g[30] = 64; assert.deepEqual([...g], [...initSettings()]);
});

test('every value of a sound, as the editor sends it and as a controller', opt, async () => {
  const d = initSound(); let n = 0;
  for (const p of PARAMS.filter((x) => !x.readOnly)) {
    const { min, max } = paramRange(p);
    for (const v of new Set([max, min, min + rnd(max - min + 1), (min + max) >> 1])) {
      if (!writeParam(d, p, v)) continue;
      const port = n++ & 1 ? 'usb' : 'din';
      await u.send(sound.sendParam(p, v, d, ctx), port);
      if (p.cc !== null) { const w = min + rnd(max - min + 1); writeParam(d, p, w); await u.send([0xb0, p.cc, w], port); }
      assert.deepEqual((await u.state()).edit, [...d], `${p.key} ${v} ${port}`);
    }
  }
  assert.ok(n > 400); assert.equal(u.lost(), 0);
  // above the range: the highest value, as receive() has it
  await u.send([0xb0, 38, 99]); assert.equal((await u.state()).edit[6], sound.receive([0xb0, 38, 99], d, ctx)[6]);
  const b = Uint8Array.from(d); sound.nameField.set(d, 'NEW NAME'); await u.send(sound.nameField.send(d, ctx, b)); assert.deepEqual((await u.state()).edit.slice(113, 127), [...d.slice(113, 127)]);
});

test('whole sounds to the edit buffer and back; bytes out of range as the OS puts them right', opt, async () => {
  for (let i = 0; i < 40; i++) {
    const d = random(); await u.send(sound.sendAll.build(d, ctx), i & 1 ? 'usb' : 'din');
    const [r] = await u.ask(sound.request(ctx)); assert.ok(sound.match(r)); assert.deepEqual([...sound.decode(r)], [...d]);
  }
  for (let i = 0; i < 20; i++) {
    const raw = Array.from({ length: 128 }, () => rnd(128)); if (i & 1) raw[112] = 0;
    const x = [0x3e, 0x16, 0x7f, 0x10, 0x7f, 0, ...raw]; await u.send([0xf0, ...x, 0x7f, 0xf7]);
    assert.deepEqual((await u.state()).edit, [...clean(raw)], `raw ${i}`);
  }
});

test('stores at the editor\'s pace on DIN, reading places, empty ones, power off', opt, async () => {
  const mem = new Map(); u.lost();
  for (const n of [0, 1, 2, 3, 4, 5, 8, 9, 99, 100, 255, 256, 400, 498]) { const d = random(); mem.set(n, [...d]); await u.send(sound.slots.store(Math.floor(n / 100), n % 100, ctx, d)); }
  assert.equal(u.lost(), 0, 'no byte lost while the flash is written');
  assert.equal((await u.state()).writes, mem.size * 257);
  await u.call({ op: 'restart' }); await u.call({ op: 'tick', ticks: 1500 }); await u.send([]);
  const a = api();
  for (const list_ of [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [498, 497], [10, 11]]) {
    const got = await readPlaces(a, list_);
    assert.deepEqual([...got].map(([n, d]) => [n, [...d]]), list_.filter((n) => mem.has(n)).sort((x, y) => list_.indexOf(x) - list_.indexOf(y)).map((n) => [n, mem.get(n)]));
  }
  await u.send(sound.slots.recall(1, 0, ctx), 'din', 30); let s = await u.state(); assert.equal(s.current, 100); assert.deepEqual(s.edit, mem.get(100));
  await u.send(sound.slots.recall(4, 98, ctx), 'usb', 30); s = await u.state(); assert.equal(s.current, 498); assert.deepEqual(s.edit, mem.get(498));
  await u.send(sound.slots.recall(3, 7, ctx), 'din', 30); assert.equal(String.fromCharCode(...(await u.state()).edit.slice(113, 117)), 'INIT');
  // one step of the complete dump
  const step = def.fullDump[0]; const got = await u.ask([...step.bytes(ctx)].flat(), 'din', 700);
  assert.ok(step.end(got.at(-1))); assert.deepEqual(got.slice(0, -1).map((m) => [...decodeSound(m)]), [0, 1, 2, 3, 4, 5, 8, 9].map((n) => mem.get(n))); assert.ok(got.slice(0, -1).every(step.accept));
});

test('the factory sounds pass unchanged, and are stored as they are', { skip: !ok || !fs.existsSync(FACTORY) }, async () => {
  const b = [...fs.readFileSync(FACTORY)]; const all = split(b).map((m) => Uint8Array.from(m)); assert.equal(all.length, 277);
  assert.equal(def.libraryItems(all).filter((i) => i.object === 'sound').length, 277);
  for (let i = 0; i < 277; i += 23) { const d = decodeSound(all[i]); await u.send(msg.toEdit(d)); assert.deepEqual((await u.state()).edit, [...d]); await u.send(Array.from(all[i]).with(3, 0x7f).with(135, 0x7f), 'din', 10); assert.deepEqual([...(await readPlaces(api(), [i])).get(i)], [...d]); }
});

test('settings: every value live, as a dump, the device ID, forgotten at power-off', opt, async () => {
  const g = initSettings(); g[30] = (await u.state()).global[30];
  for (const p of SETTINGS.filter((x) => !x.readOnly && x.key !== 'deviceId')) {
    const { min, max } = paramRange(p);
    for (const v of new Set([max, min + rnd(max - min + 1), initSettings()[p.offset]])) if (writeParam(g, p, v)) { await u.send(global.sendParam(p, v, g, ctx)); assert.deepEqual((await u.state()).global, [...g], `${p.key} ${v}`); }
  }
  for (let i = 0; i < 10; i++) {
    const r = random(SETTINGS, initSettings()); r[3] = 0; r[11] = 0; r[21] = 0; r[30] = 64; // MIDI Thru and a stack pass on what comes in
    await u.send(msg.settings(r, ctx), i & 1 ? 'usb' : 'din', 60);
    const got = global.decode((await u.ask(global.request(ctx)))[0]); r[30] = got[30]; assert.deepEqual([...got], [...r]); // 30: the Volume knob has the last word
    assert.equal((await u.ask(msg.askSettings({ deviceId: r[4] }))).length, 1); assert.equal((await u.ask(msg.askSettings({ deviceId: (r[4] + 1) % 127 }))).length, 0);
  }
  await u.call({ op: 'restart' }); await u.call({ op: 'tick', ticks: 1500 }); await u.send([]);
  const now = (await u.state()).global; now[30] = 64; assert.deepEqual(now, [...initSettings()]);
});

test('the texts of the display', opt, async () => {
  const img = fs.readFileSync('re/waldorf/pulse2/p2.bin');
  const text = async (items) => (await u.call({ op: 'text', items })).map((t) => String.fromCharCode(...t).trim());
  const TRIG = 'SNG1 SNG2 RET1 RET2 RET3'; const LOOP = 'OFF A-D D-D';
  const SRC = 'OFF,LFO1,LFO1*MODW,LFO1*PRS,LFO2,LFO2*ENVA,ENVF,ENVA,VELOCITY,KEYTRACK,PITCH FLW,PITCHBEND,MODWHEEL,PRESSURE,BREATH CT,CONTROL-X,V.RELEASE,M-ACCU,M-PRODUCT,M-DELAY,M-SMOOTH,M-MIN,M-MAX,K-HIGHEST,K-LOWEST';
  const DST = 'PITCH,OSC1 PITCH,OSC2 PITCH,OSC3 PITCH,PULSEWIDTH1,PULSEWIDTH2,OSC1 LEVEL,OSC2 LEVEL,OSC3 LEVEL,NOISE LEVEL,CUTOFF,RESONANCE,VOLUME,PANNING,LFO1 SPEED,MOD1 AMOUNT,DRIVE,GLIDE RATE,ENVF RATES,ENVA RATES,UNISON DET,PARA FADE1,PARA FADE2,ARP SWING,CV OUT,M-ACCU,M-PRODUCT,M-DELAY,M-SMOOTH,M-MIN,M-MAX,VCF ENV AMT';
  const LISTS = {
    0: 'PWM SAW TRI APW UNISON-M UNISON-P UNIAPW-M UNIAPW-P PARA-8 PARA-4', 6: 'PWM SAW TRI X3-PWM X1-PWM', 12: 'SQR SAW TRI EXT FB', 13: 'MIX LEVEL2 VCF DRIVE', 19: 'SINE TRI SAW SQR S&H sSIN sTRI sSAW sSQR sS&H',
    23: 'OFF NORM FNGR FNON FOFF', 28: LOOP, 34: LOOP, 29: TRIG, 35: TRIG, 36: 'OFF ON HOLD', 41: 'UP DOWN ALT RAND #UP #DWN #ALT', 45: 'LP24 LP12 BP12 HP12', 49: 'NONE TUBE FUZZ FX',
    127: 'NONE ARP ATMO BASS DRUM FX KEYS LEAD MONO PAD PERC POLY SEQ DUB LUSH STRG PLUK WIND NOIS EXFX INIT',
  };
  const same = (a, b, what) => assert.equal(String(a).toUpperCase().replace(/[^A-Z0-9.%-]/g, ''), String(b).toUpperCase().replace(/[^A-Z0-9.%-]/g, ''), what);
  let n = 0;
  for (const p of PARAMS.filter((x) => !x.hidden && !(x.offset >= 90 && x.offset < 106))) {
    const { min, max } = paramRange(p); const fmt = img[0xfec0 + 8 * p.offset + 6];
    assert.deepEqual([img[0xfec4 + 8 * p.offset], img[0xfec5 + 8 * p.offset]], RANGES[p.offset], `${p.key} range`); assert.equal(img[0xfec7 + 8 * p.offset], p.cc ?? 0, `${p.key} controller`);
    const values = Array.from({ length: Math.min(max, p.offset === 127 ? 20 : max) - min + 1 }, (_, i) => min + i);
    const os = await text(values.map((v) => [fmt, v])); n += os.length;
    const words = LISTS[p.offset]?.split(' ') || (p.options?.length === 25 ? SRC.split(',') : p.options?.length === 32 ? DST.split(',') : null);
    if (words) { assert.deepEqual(os.map((t, i) => (t.endsWith(` ${words[i]}`) ? words[i] : t)), words, p.key); // a picture of the wave comes before some
      assert.equal(p.options.length, p.offset === 127 ? 22 : words.length, p.key); continue; }
    values.forEach((v, i) => {
      const mine = formatParam({ ...p, unit: '' }, v).replace(/ (oct|steps?|st|BPM)$/, '');
      if (p.offset === 39) { const f = /\((.*)\)/.exec(mine)?.[1] ?? mine; assert.ok(os[i].endsWith(f), `${p.key} ${v}: ${mine} / ${os[i]}`); return; }
      if (p.offset === 50) { same(mine === 'Center' ? 'CNT' : mine, os[i], `pan ${v}`); return; }
      same(mine.replace(/^\+/, ''), os[i].replace(/^\+/, ''), `${p.key} ${v}`);
    });
  }
  const lfo = PARAMS.find((p) => p.key === 'p18'); const d = initSound(); d[19] = 6; const { format } = lfo.dynamic(d);
  (await text(Array.from({ length: 128 }, (_, v) => [0x22, v]))).forEach((t, v) => { const m = format(v); const f = /\((.*)\)/.exec(m)?.[1] ?? m.replace(' bars', ''); assert.ok(t === f || t.endsWith(` ${f}`), `synced ${v}: ${m} / ${t}`); });
  for (const p of SETTINGS.filter((x) => !x.hidden && !['channel', 'controlX', 'cvAmp'].includes(x.key))) {
    const { min, max } = paramRange(p); const fmt = img[0x102c6 + 8 * p.offset]; assert.deepEqual([img[0x102c4 + 8 * p.offset], img[0x102c5 + 8 * p.offset]], [min, max], p.key);
    const values = Array.from({ length: max - min + 1 }, (_, i) => min + i); const os = await text(values.map((v) => [fmt, v])); n += os.length;
    const SHORT = { txParameter: ['OFF', 'CC', 'SYSEX', 'CC+SYS'], clock: ['AUTO', 'INTERNAL', 'EXTERNAL'], gate: ['HIGH', 'LOW'], cvMode: ['V/OCT', 'V/HZ'] }[p.key];
    if (SHORT) { assert.deepEqual(os, SHORT); continue; }
    values.forEach((v, i) => { const m = formatParam(p, v).replace(/ (st|Hz)$/, ''); if (p.key === 'panning') same(m === 'Center' ? 'CNT' : m, os[i], p.key); else same(m.replace(/^\+/, ''), os[i].replace(/^\+/, '').replace(/HZ$/i, ''), `${p.key} ${v}`); });
  }
  assert.ok(n > 3000);
});

test('the unit\'s knobs move the editor, by controllers and by SysEx', opt, async () => {
  await u.send(msg.toEdit(initSound()));
  let d = Uint8Array.from((await u.state()).edit); let moved = 0; const seen = new Set();
  for (const [tx, page] of [[3, 0], [2, 0], [3, 8], [2, 8], [3, 1], [3, 2], [3, 4], [2, 4]]) {
    await u.send(msg.setting(10, tx, ctx));
    if (page) { await u.call({ op: 'press', buttons: page, ticks: 60 }); await u.call({ op: 'press', buttons: 0, ticks: 60 }); }
    for (let e = 0; e < 6; e++) for (const by of [3, -2]) {
      const out = split((await u.call({ op: 'turn', encoder: e, by, ticks: 60 })).din);
      for (const m of out) { const o = sound.receive(m, d, ctx); if (o) { d = o; moved++; seen.add(m[0] === 0xf0 ? m[5] : `cc${m[1]}`); } }
      if (!out.length) { d = Uint8Array.from((await u.state()).edit); continue; } // the unit sends nothing for some: the random pattern, the big dial on the arpeggiator page
      assert.deepEqual([...d], (await u.state()).edit, `page ${page} knob ${e}, sent as ${tx}`);
    }
  }
  assert.ok(moved > 20 && seen.size > 6, `${moved} ${[...seen]}`);
});

test('programs of the first Pulse: converted as the OS does it', opt, async () => {
  const p = pulse.objects[0];
  for (let i = 0; i < 60; i++) {
    const old = random(p.params.filter((x) => !['number', 'b74'].includes(x.key)), p.init()); old[69] = i; if (i > 40) old[35] = i * 2 + 5; if (i === 9) old[3] = old[7] = 0;
    await u.send(Array.from(p.toSyx(old, ctx)), i & 1 ? 'usb' : 'din', 30);
    const os = (await u.state()).edit; assert.deepEqual([...osConversion(old).slice(0, 113)], os.slice(0, 113), `program ${i}`); assert.equal(os[127], 8);
    await u.send(msg.toEdit(fromPulse(old).data)); assert.deepEqual((await u.state()).edit, [...fromPulse(old).data]);
  }
});

test('the first Pulse\'s arpeggiator rhythms: the same steps in time', opt, async () => {
  const p = pulse.objects[0]; await u.send(msg.setting(9, 1, ctx)); await u.send(msg.setting(6, 1, ctx));
  for (const k of [0, 6, 13, 14, 15]) {
    const old = p.init(); old[50] = 1; old[52] = 16 + k; old[53] = 60; old[54] = 0; old[51] = 0;
    await u.send(msg.toEdit(fromPulse(old).data)); await u.send([0x90, 60, 100]);
    const on = []; let m = [];
    for (let t = 0; t < 2600; t++) for (const b of (await u.call({ op: 'tick', ticks: 1 })).usb) { m = b > 127 ? [b] : [...m, b]; if (m.length === 3 && m[0] === 0x90 && m[2]) on.push(t); }
    await u.send([0x80, 60, 0]); await u.call({ op: 'tick', ticks: 300 }); await u.send([]);
    const steps = on.slice(1).map((t, i) => t - on[i]); const ms = 60000 / 166 / 24; // a MIDI clock at 46 + 2 x 60 BPM
    const got = steps.map((x) => Math.round(x / ms)); const want = Array.from({ length: 40 }, () => RHYTHMS[k]).flat();
    // the first note comes by itself: compare from the second on, at the place in the rhythm that fits
    const fits = RHYTHMS[k].some((_, from) => got.slice(1, 12).every((x, i) => Math.abs(x - want[from + i]) <= 1));
    assert.ok(on.length > 10 && fits, `rhythm ${k}: ${got} / ${RHYTHMS[k]}`);
  }
});

