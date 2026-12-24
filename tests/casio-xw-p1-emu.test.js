// The XW-P1 editor against the unit's own OS 1.11 in the emulator (tools/casio/xwp1_unit.py): the app's client reads, stores and
// edits there. Skipped without the emulator or the OS image.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/casio-xw-p1.js';
import * as X from '../js/devices/defs/casio-xw-p1-codec.js';
import * as P from '../js/devices/defs/casio-xw-p1-params.js';
import * as Q from '../js/devices/defs/casio-xw-p1-seq.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { CAT, MEM } = X;
const tool = fileURLToPath(new URL('../tools/casio/xwp1_unit.py', import.meta.url));
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const diff = (a, b) => (a.length === b.length ? Array.from(a).map((v, i) => (v === b[i] ? null : `${i}: ${v} / ${b[i]}`)).filter(Boolean) : [`${a.length} bytes / ${b.length}`]);

/** Bytes of a performance the unit works out itself: copies of part 1's sends and tone, and a flag for "changed". */
const OWN = [206, 207, 208, 212, 213, 248];
async function start() {
  if (!fs.existsSync(tool)) return null;
  const p = spawn('python', [tool], { stdio: ['pipe', 'pipe', 'ignore'] }); p.on('error', () => {}); p.stdin.on('error', () => {});
  const it = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator](), first = await it.next();
  if (first.done || !JSON.parse(first.value).ready) return null;
  let tail = Promise.resolve(), rest = [], waiting = 0;
  const line = (s) => { const r = tail.then(async () => { p.stdin.write(`${s}\n`); const a = JSON.parse((await it.next()).value); if (a?.error) throw new Error(`${s.slice(0, 60)}: ${a.error}`); return a; }); tail = r.catch(() => {}); return r; };
  const t = new Emitter(); t.output = {};
  const out = (h) => { let n = 0; for (const x of Buffer.from(h, 'hex')) { if (x === 0xf0) rest = [x]; else if (rest.length && x < 0xf8) { rest.push(x); if (x === 0xf7) { n++; const m = Uint8Array.from(rest); rest = []; const a = def.answer(m); if (a) t.send(a); t.emit('sysex', m); } } } return n; };
  const errors = [];
  // time goes on in the unit for a while after each message, then stands still
  t.send = (m) => {
    waiting++;
    line(`midi ${Buffer.from(m).toString('hex')} ${Math.max(8, Math.ceil(def.gapAfter(m) / 4))}`).then(async (h) => { let n = out(h); for (let i = 0; i < 5 && waiting === 1 && !n; i++) n = out(await line('run 30')); }).catch((e) => errors.push(e)).finally(() => { waiting--; });
  };
  const idle = async () => { do { await new Promise((r) => { setTimeout(r, 3); }); } while (waiting); assert.deepEqual(errors.splice(0).map(String), []); };
  const client = new DeviceClient(t, { minGap: 0, timeout: 20000 }), ctx = { channel: 0, names: {} };
  const send = async (o) => { for (const m of list(o)) t.send(m); await idle(); };
  const api = { g: { client, ctx, transport: t, objectData: {} }, ctx, send: (o) => { for (const m of list(o)) t.send(m); } };
  await line('run 200');
  return { api, send, idle, line, close: () => { p.stdin.end(); } };
}
const u = await start(), opts = { skip: u ? false : 'no XW-P1 emulator or OS image here' };
after(() => u?.close());

test('XW-P1 OS: every kind of data is read, stored in a user place and read back the same', opts, async () => {
  for (const o of def.objects) {
    if (!o.slots || o.notLive) continue; // sequences, chains, arpeggios and phrases: the last test
    const d = o.init(); o.setName(d, 'Tryout');
    await u.send(o.slots.store(0, 3, u.api.ctx, d)); const back = await o.slots.fetch(u.api, 0, 3); await u.idle();
    if (P.KINDS.some((k) => k.key === o.key)) assert.equal(await o.slots.stored(u.api, 0, 3, d), true, `${o.key}: ${diff(back, d).slice(0, 12)}`);
    else if (o.key === 'performance') { assert.equal(await o.slots.stored(u.api, 0, 3, d), true, o.key); assert.deepEqual(diff(back, await o.fetch(u.api)), []); await u.idle(); } else assert.deepEqual(diff(back, d), [], o.key);
    assert.equal(o.name(back), 'Tryout');
    const far = o.slots.banks.at(-1)[0]; if (far >= 100) { const x = await o.slots.fetch(u.api, far, 2); await u.idle(); assert.equal(o.name(x), o.slots.names(far)[2].trim(), `${o.key}: name of a preset`); }
  }
});

test('XW-P1 OS: names are read alone', opts, async () => {
  const got = []; await obj('drums').slots.scanBank(u.api, 0, (i, n) => { got[i] = n; }); assert.equal(got.length, 10); assert.equal(got[3], 'Tryout');
});

for (const key of [...P.KINDS.map((k) => k.key), 'dsp', 'performance']) {
  test(`XW-P1 OS: ${key}: whole to the edit memory, then each parameter alone`, opts, async () => {
    const o = obj(key), d = o.init(), cat = P.KINDS.find((k) => k.key === key)?.cat;
    if (key === 'performance') await u.send(o.slots.recall(0, 3));
    await u.send(o.sendAll.build(d));
    const whole = await o.fetch(u.api); await u.idle();
    // the unit works out a wave's first number itself; byte 16 of the running effect is the reverb send of the tone that is on
    const waveBytes = new Set(o.params.filter((p) => /^(PCM w|W)ave$/.test(p.label)).flatMap((p) => { const f = p.fields[0].offset; return key === 'solo' ? [f - 2, f - 1, f + 3] : [f - 2, f - 1]; }));
    const own = (i) => (key === 'performance' && OWN.includes(i)) || waveBytes.has(i) || (key === 'dsp' && i === 16) || (cat && (i === 2 || i === 3)); // 2, 3: where the tone's data lies
    assert.deepEqual(diff(whole, d).filter((x) => !own(parseInt(x, 10))), [], `${key} whole`);
    const step = o.params.length > 1000 ? 13 : 1, sent = Uint8Array.from(whole), seen = [];
    for (const [i, p0] of o.params.entries()) {
      if (i % step || p0.tone || p0.effectType) continue;
      const p = { ...p0, ...(p0.dynamic?.(sent, { names: {} }) ?? {}) }; if (p.hidden) continue;
      if (p.at.param === 0xa1 && key === 'performance') continue; // brings in a mixer: below
      const { min, max } = paramRange(p), now = readParam(sent, p), opt = p.options?.map(([v]) => v), v = opt ? opt[(opt.indexOf(now) + 1 + (i % 5)) % opt.length] : now === max ? min : max;
      writeParam(sent, p, v); u.api.send(o.sendParam(p0, v, sent, u.api.ctx)); seen.push([p0, v]);
    }
    await u.idle(); const got = await o.fetch(u.api); await u.idle();
    const bad = seen.filter(([p]) => { const q = { ...p, ...(p.dynamic?.(got, { names: {} }) ?? {}) }; return !q.hidden && readParam(got, q) !== readParam(sent, q); }).map(([p, v]) => `${p.group} ${p.label}: ${v} is ${readParam(got, p)}`);
    assert.deepEqual(bad, []); assert.ok(seen.length > (key === 'dsp' ? 1 : 5)); // an effect's values, type by type: below
    assert.deepEqual(diff(got, sent).filter((x) => !own(parseInt(x, 10))), [], `${key}: other bytes`);
  });
}

test('XW-P1 OS: settings, each alone', opts, async () => {
  const o = obj('setup'), before = await o.fetch(u.api), d = Uint8Array.from(before); await u.idle();
  const skip = /^(MIDI In|USB In|Device ID|Local control)$/;
  for (const p of o.params) { if (skip.test(p.label)) continue; const { min, max } = paramRange(p), now = readParam(d, p); writeParam(d, p, p.options ? p.options.find(([v]) => v !== now)[0] : now === max ? min : max); u.api.send(o.sendParam(p, 0, d)); }
  await u.idle(); const got = await o.fetch(u.api); await u.idle();
  for (const p of o.params) assert.equal(readParam(got, p), readParam(d, p), p.label);
  await u.send(o.toSyx(before)); assert.deepEqual(diff(await o.fetch(u.api), before), []); await u.idle();
});

test('XW-P1 OS: choosing an effect type loads the starting values the editor knows; a part\'s tone keeps its sends', opts, async () => {
  const o = obj('dsp'), type = o.params[0], d = o.init(); await u.send(o.sendAll.build(d));
  for (const [v] of type.options.filter((_x, i) => i % 7 === 0)) { writeParam(d, type, v); await u.send(o.sendParam(type, v, d)); const got = await o.fetch(u.api); await u.idle(); for (const p0 of o.params) { const p = { ...p0, ...(p0.dynamic?.(d, { names: {} }) ?? {}) }; if (!p.hidden) assert.equal(readParam(got, p), readParam(d, p), `effect ${v}: ${p.label}`); }
    for (const p0 of o.params.slice(1)) { const p = { ...p0, ...(p0.dynamic(d, { names: {} }) ?? {}) }; if (p.hidden) continue; const now = readParam(d, p), { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options.find(([x]) => x !== now)[0] : now === max ? min : max); u.api.send(o.sendParam(p0, 0, d)); }
    await u.idle(); assert.deepEqual(diff(await o.fetch(u.api), d).filter((x) => !x.startsWith('16:')), [], `effect ${v}: values`); await u.idle();
  }
  const f = obj('performance'), e = f.init(); await u.send(f.sendAll.build(e));
  for (const part of [0, 5, 15]) { const p = f.params.filter((x) => x.tone)[part]; writeParam(e, p, [540, 303][part & 1]); await u.send(f.sendParam(p, 0, e)); }
  const got = await f.fetch(u.api); await u.idle(); assert.deepEqual(diff(got, e).filter((x) => { const i = parseInt(x, 10); return !OWN.includes(i); }), []);
});

test('XW-P1 OS: a step sequence chosen in a performance sets the parts, and the page gets them', opts, async () => {
  const o = obj('performance'), d = o.init(), p = o.params.find((x) => x.at.param === 0xa1); await u.send(o.sendAll.build(d)); writeParam(d, p, 3);
  const got = []; const on = (raw) => { const x = o.receive(raw); if (x) got.push(x); }; u.api.g.transport.on('sysex', on); await u.send(o.sendParam(p, 3, d)); u.api.g.transport.off?.('sysex', on);
  assert.equal(got.length, 1); assert.equal(readParam(got[0], p), 3); assert.ok(diff(got[0], d).length > 9, String(diff(got[0], d)));
  const now = await o.fetch(u.api); await u.idle(); assert.deepEqual(diff(now, got[0]), []);
});

test('XW-P1 OS: a step sequence, chain, arpeggio and phrase with changes in every part come back', opts, async () => {
  for (const key of ['sequence', 'chain', 'arpeggio', 'phrase']) {
    const o = obj(key), d = o.init(); let n = 0;
    for (const [i, p0] of o.params.entries()) { const p = { ...p0, ...(p0.dynamic?.(d, { names: {} }) ?? {}) }; if (p.hidden || i % (key === 'sequence' ? 5 : 1)) continue; const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[i % p.options.length][0] : min + (i * 7) % (max - min + 1)); n++; }
    assert.ok(n > 2); await u.send(o.slots.store(0, 98, u.api.ctx, d)); assert.deepEqual(diff(await o.slots.fetch(u.api, 0, 98), d), [], key); await u.idle();
  }
  assert.ok(Q.initSequence());
});
