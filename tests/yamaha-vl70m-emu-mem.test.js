// The VL70-m editor against the unit's own operating system (V1.11) in an H8/300H interpreter (not in git: skipped without it):
// memories, names, the complete dump, an Internal voice from a file, a part other than 1. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-vl70m.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('vl70_unit.mjs')) && fs.existsSync(file('mu50_check.mjs')) ? await import(file('vl70_unit.mjs').href) : null;
const C = U ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 600000 };
const { F } = T;
const V = def.objects.find((o) => o.key === 'voice');
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const hidden = new Set(['voice', 'element']);
const unusedFx = (d) => F.VOICE_PARAMS.filter((p) => /^(reverb|chorus|variation|insert1)P\d+$/.test(p.key) && p.dynamic(d, {}).hidden).flatMap((p) => Array.from({ length: p.size || 1 }, (_, i) => p.offset + i));
const differAt = (want, got, places) => { const skip = new Set([...unusedFx(want), ...F.OFF_IN_MEMORY]); return places.filter((o) => !skip.has(o) && want[o] !== got[o]).map((o) => `${o.toString(16)}: ${want[o]} / ${got[o]}`).join(', '); };
function voiceOf(base, seed, name, ctx) {
  const d = C.fill(V.params.filter((p) => !hidden.has(p.kind)), Uint8Array.from(base), ctx, C.random(seed));
  F.setName(d, name); F.setVlName(d, 'Element 1', F.ELEMENT);
  d.set([1, 20], F.PART9 + 0x1b); // the element of Pr2 021
  return d;
}

test('VL70-m: Store to Internal and Custom, Get, names, the complete dump, an Internal voice from a file', opt, async () => {
  const u = new U.Vl70Unit(def), e = U.editorOver(u, def), g = e.g;
  g.client.s.timeout = 2500;
  await e.load('system');
  const start = await e.load('voice');
  const a = voiceOf(start, 5, 'Mem A', g.ctx), b = voiceOf(start, 6, 'Mem B', g.ctx);
  const api = e.api('voice');
  u.all(V.slots.store(F.INT, 9, g.ctx, a), g.ctx);
  u.all(V.slots.store(F.CUS, 2, g.ctx, b), g.ctx);
  assert.equal(await u.onItsClock(() => V.slots.fetchName(api, F.INT, 9)), 'Mem A');
  assert.equal(await u.onItsClock(() => V.slots.fetchName(api, F.CUS, 2)), 'Mem B');
  const int = await u.onItsClock(() => V.slots.fetch(api, F.INT, 9));
  assert.equal(differAt(a, int, F.INTERNAL), '', 'Internal 010');
  const cus = await u.onItsClock(() => V.slots.fetch(api, F.CUS, 2));
  assert.equal(differAt(b, cus, [...F.CUSTOM, ...Array.from({ length: F.VL_SIZE }, (_, i) => F.ELEMENT + i)]), '', 'Custom 003');
  assert.deepEqual([...cus.subarray(F.PART9 + 0x1b, F.PART9 + 0x1d)], [2, 2]);

  // the complete dump: system, current voice, Custom 1-3 and Internal 1-10, one after another
  const msgs = [];
  for (const s of fullDumpSteps(def).filter((s) => !/Custom 00[456]|Internal 0([2-9]\d|1[1-9])|Internal 06/.test(s.label))) {
    const r = u.ask(s.bytes(g.ctx), s.accept, { rest: 0, wait: s.timeout });
    assert.ok(r, s.label); msgs.push(r);
  }
  const items = def.libraryItems(msgs);
  assert.deepEqual([items.find((i) => i.key === 'int-9').name, items.find((i) => i.key === 'cus-2').name], ['Mem A', 'Mem B']);
  const played = V.fromSyx(items.find((i) => i.key === 'voice').msgs);
  assert.equal(differAt(cus, played, F.CUSTOM), '', 'the current voice in the dump');

  // the Internal voice of that dump, sent to what plays: the unit loads the element, the rest follows
  const back = V.fromSyx(items.find((i) => i.key === 'int-9').msgs);
  assert.equal(back[F.PARTIAL], 1);
  u.all(V.sendAll.build(back, g.ctx), g.ctx);
  const now = await e.load('voice');
  assert.equal(differAt(a, now, F.INTERNAL), '', 'Internal from a file');
  assert.deepEqual([...now.subarray(F.ELEMENT + 0x3d)], [...int.subarray(F.ELEMENT + 0x3d)], 'its element');

  // reading right after changes: the unit goes on
  for (let n = 0; n < 6; n++) {
    const p = V.params.find((x) => x.key === 'v08_0b');
    now[p.offset] = 40 + n;
    for (const m of list(V.sendParam(p, now[p.offset], now, g.ctx))) u.send(m, g.ctx);
    assert.equal((await u.onItsClock(() => V.slots.fetchName(api, F.INT, 9))), 'Mem A');
  }
});

test('VL70-m: VL-XG on part 3', opt, async () => {
  const u = new U.Vl70Unit(def), e = U.editorOver(u, def), g = e.g;
  g.client.s.timeout = 2500;
  u.send(F.modeMsg({}, F.VLXG));
  u.m.ms(1500); u.m.press(['PART+'], 60, 300); u.m.press(['PART+'], 60, 300); u.take();
  const sys = await e.load('system');
  assert.deepEqual([sys[F.MODE_AT], sys[F.PART_AT]], [F.VLXG, 2], u.show().join('|'));
  const start = await e.load('voice');
  const d = voiceOf(start, 9, 'x', g.ctx);
  d.set(start.subarray(F.NAME, F.PARTIAL), F.NAME); d.set(start.subarray(F.PART9 + 0x17, F.NAME), F.PART9 + 0x17);
  d.set([81, 113, 33], F.PART + 1);
  u.all(V.sendAll.build(d, g.ctx), g.ctx);
  const got = await e.load('voice');
  assert.equal(differAt(d, got, Array.from({ length: F.PART9 + 0x17 }, (_, i) => i)), '');
  assert.equal(F.voiceName(got), 'Birdland');
});
