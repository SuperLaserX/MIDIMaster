// The ADS and ADS-K editors against the units' own OS 2.00 in the emulator (tools/dynacord). Skipped without the firmware or tools.
// All values of all settings: node tools/dynacord/check_ads.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { paramRange } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const url = new URL('../tools/dynacord/check_ads.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null;
const opts = (unit) => ({ skip: T?.present(unit) ? false : 'no Dynacord firmware here' }), UNITS = ['ads', 'adsk'], up = (n) => Array.from({ length: n }, (_, i) => i);
let seed = 11; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
/** A mix with sounds of its own on every channel, all settings any value they can have; rising: with keys for all sample groups. */
function anyMix(M, name, rising = rnd(2)) {
  const d = M.emptyMix(name);
  for (const p of M.PARAMS) if (!p.readOnly) { const { min, max } = paramRange(p); M.write(d, p.part, p.key.split('.')[1], p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); }
  if (rising) for (let c = 0; c < 8; c++) for (let z = 1; z < 20; z++) M.write(d, c, `z${z}high`, z * (2 + (c % 5)));
  for (let c = 0; c < 8; c++) M.setDrumName(d, c, c === 6 ? '' : `${name.slice(0, 5)} ${c + 1}`);
  return d;
}
function apiOf(b) {
  const g = { ctx: { channel: 9, loaded: new Set(), names: {} } };
  return { g, ctx: g.ctx, send: (l) => T.wire(b, l), request: async (m, match, map) => { const r = T.ask(b, m).find((x) => match(x)); if (!r) throw new Error('no answer'); return map(r); } };
}
/** The pitch the sound chip is given (command A5) for a key, or null: not played. */
const hit = (b, n) => { let v = 0, got = null; b.log = (rw, a, x) => { if (rw !== 'w') return; if (a === 0xe20005) v = (x << 8) | (v & 255); if (a === 0xe20007) v = (v & 0xff00) | x; if (a === 0xe2000f && x === 0xa5 && got === null) got = v; }; b.midi([0x90, n, 100]); b.run(60); b.log = null; b.midi([0x80, n, 0]); b.run(400); return got; };

for (const unit of UNITS) test(`${unit} OS: every setting as its display shows it (ends and middle), single edits, settings and samples`, opts(unit), () => {
  const b = T.open(unit);
  for (const r of [T.checkChannels(b, [0, 6], { some: true }), T.checkGlobal(b)]) { assert.deepEqual(r.wrong, []); assert.ok(r.count > 700); }
  assert.deepEqual(T.checkEdits(b, (n) => rnd(n), 16), []);
  T.sendSample(b, up(1200).map((i) => (i % 50) * 300)); assert.deepEqual(T.checkSample(b).wrong, []);
  const { M } = b, d = M.initMix(); M.write(d, 0, 'z1softSample', 2); T.put(b, M.mixMsgs(d));
  assert.match(T.page(b, [2, 1, 2]), /SOFT SAMPLE.*NEW 001/); assert.match(T.page(b, [2, 1, 8]), /MEDIUM SAMPLE.*no sample/);
});
for (const unit of UNITS) test(`${unit} OS: sample groups: inserted and deleted as the unit does, played by their keys, group 20 kept from hanging it`, opts(unit), () => {
  const b = T.open(unit), { M } = b;
  for (let r = 0; r < 12; r++) {
    const d = M.initMix(), n = 1 + rnd(20), c = rnd(8), z = 1 + rnd(19); let k = 0;
    for (let i = 1; i <= n; i++) { k += rnd(10); M.write(d, 0, `z${i}high`, i === n ? 128 : Math.min(k++, 127)); M.write(d, 0, `z${i}softVolume`, i); }
    d.copyWithin(10 + 384 * c, 10, 394);
    for (const insert of [true, false]) {
      T.put(b, M.mixMsgs(d)); b.w8(0x40fe77, c); b.w8(0x40fe86, z - 1); b.w8(0x407722, insert ? 21 : 22); b.call(0xc8a0); // the unit's own routine
      const want = M.channelBytes((insert ? M.insertZone : M.deleteZone)(d, c, z), c), got = b.ram.slice((T.EDIT & 0xffff) + 384 * c, (T.EDIT & 0xffff) + 384 * (c + 1));
      assert.deepEqual([...got].map((v, i) => (i === 0x120 && v < 127 ? 0x80 : v)), [...want], `${insert ? 'insert' : 'delete'} ${z} of ${n}`);
    }
  }
  T.toMixPage(b);
  const d = M.initMix(); M.write(d, 0, 'z1high', 59); M.write(d, 0, 'z2high', 62); M.write(d, 0, 'z2softSample', 1); M.write(d, 0, 'z2softVolume', 50); M.write(d, 0, 'z2softRef', 48); M.write(d, 0, 'z2mediumFrom', 15); M.write(d, 0, 'z2loudFrom', 15);
  T.put(b, M.mixMsgs(d)); assert.equal(hit(b, 48), hit(b, 60) / 4); assert.ok(hit(b, 62)); assert.equal(hit(b, 63), null);
  M.write(d, 0, 'z2high', 128); T.put(b, M.mixMsgs(d)); assert.ok(hit(b, 63) && hit(b, 127), 'a group at 128 plays to the top');
  // twenty groups: a raw limit below 127 in the last one hangs the unit; the editor's own messages never hold one, and a file's are put right
  const all = M.initMix(); for (let z = 1; z <= 20; z++) { if (z < 20) M.write(all, 0, `z${z}high`, 3 * z); M.write(all, 0, `z${z}softSample`, 1); }
  all[10 + 0x120] = 60; const raw = M.writeMsg(1, 0, M.channelBytes(M.initMix(), 0)); M.channelBytes(all, 0).forEach((v, i) => { raw[10 + 2 * i] = v >> 7; raw[11 + 2 * i] = v & 127; });
  const right = b.def.rewriteOnSend(Uint8Array.from(raw)); assert.equal(right.length, 1); assert.deepEqual([...right[0]], M.writeMsg(1, 0, M.channelBytes(all, 0)));
  T.put(b, [...right, M.applyMsg(1)]); assert.ok(hit(b, 1)); assert.ok(T.ask(b, M.message(M.CMD.askName)).length);
  T.put(b, [raw, M.applyMsg(1)]); assert.equal(hit(b, 1), null); assert.equal(T.ask(b, M.message(M.CMD.askName)).length, 0, 'the unit hangs with the raw one');
});
for (const unit of UNITS) test(`${unit} OS: mixes are stored with their sounds, read back and played, whatever the settings`, opts(unit), async () => {
  const b = T.open(unit), { M } = b, [mix, global, chain] = b.def.objects, api = apiOf(b), one = anyMix(M, 'FIRST KIT', 1), other = anyMix(M, 'OTHER', 0);
  api.send(mix.slots.store(0, 0, api.ctx, one)); b.run(1000); assert.match(b.lcd(), /MIX 01.*FIRST KIT/);
  api.send(mix.slots.store(0, 49, api.ctx, other)); assert.ok(await mix.slots.stored(api, 0, 49, other)); assert.ok(await mix.slots.stored(api, 0, 0, one)); assert.ok(!M.heldAs(one, other));
  const set = M.initGlobal(), steps = M.initChain(); set[M.SET.programChange] = 0; set[M.SET.basic] = 4; steps[0] = 1; steps[1 + 50] = 9;
  api.send([...global.sendAll.build(set), chain.sendAll.build(steps)]);
  assert.ok(M.heldAs(other, await mix.slots.fetch(api, 0, 49))); assert.deepEqual(await global.fetch(api), set); assert.deepEqual(await api.request(chain.request(), chain.match, chain.decode), steps);
  await mix.slots.play(api, 0, 0); b.run(300); assert.match(b.lcd(), /MIX 01.*FIRST KIT/);
  assert.equal(T.ask(b, M.message(M.CMD.askDrums)).map(M.drumsOf)[0].filter((n) => /^(FIRST|OTHER)/.test(n)).length, 14);
  const two = M.initMix(); M.setDrumName(two, 0, 'SAME'); M.setDrumName(two, 7, 'SAME'); M.write(two, 0, 'ramp', 7); M.write(two, 7, 'ramp', 33); assert.deepEqual(M.clashes(two), ['SAME']);
  api.send(mix.slots.store(0, 3, api.ctx, two)); assert.ok(await mix.slots.stored(api, 0, 3, two)); assert.equal(M.read(await mix.slots.fetch(api, 0, 3), 0, 'ramp'), 33);
  for (let r = 0; r < 8; r++) { const d = anyMix(M, `ANY ${r}`); T.put(b, M.mixMsgs(d)); for (let i = 0; i < 6; i++) { const ch = rnd(16), n = rnd(128); b.midi([0x90 | ch, n, 1 + rnd(127)]); b.run(30); b.midi([0x80 | ch, n, 0]); b.run(20); } b.run(200); assert.deepEqual(await mix.fetch(api), d, `round ${r}`); }
  // the four switches: only the ADS-K heeds them
  const e = M.initMix(); e[10 + 0x17f] = 11; T.put(b, M.mixMsgs(e)); b.run(300); assert.equal(hit(b, 60) !== null, unit === 'ads');
});
for (const unit of UNITS) test(`${unit} OS: the names, the complete dump, and the dump sent back to a unit just switched on`, opts(unit), async () => {
  const b = T.open(unit), { M, def } = b, [mix, , chain] = def.objects, api = apiOf(b), mem = new Map([1, 2, 3, 27, 50].map((n) => [n, anyMix(M, `KT${n}`)]));
  for (const [n, d] of mem) api.send(mix.slots.store(0, n - 1, api.ctx, d));
  const now = anyMix(M, 'UNSAVED'); api.send(mix.sendAll.build(now, api.ctx));
  const names = []; await mix.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names[26], 'KT27'); b.run(300);
  assert.deepEqual(await mix.fetch(api), now, 'the mix being played is put back');
  const on = M.initChain(); on[0] = 1; api.send([chain.sendAll.build(on)]);
  const results = [];
  for (const step of def.fullDump) { const messages = T.ask(b, step.bytes(api.ctx), 6000).filter(step.accept); assert.ok(typeof step.expect === 'number' ? messages.length === step.expect : step.expect(messages), step.label); results.push({ step, messages, count: messages.length }); }
  def.afterFullDump({ results, send: (m) => api.send([m]) }); b.run(300);
  assert.deepEqual(await mix.fetch(api), now); assert.equal((await api.request(chain.request(), chain.match, chain.decode))[0], 1);
  const all = results.flatMap((r) => r.messages); assert.ok(all.every((m) => !def.skipOnSend(m) && !def.rewriteOnSend(m))); assert.equal(def.libraryItems(all).length, 53);
  const c = T.open(unit), fresh = apiOf(c); fresh.send(all.filter((m) => !M.chainOf(m)));
  for (const [n, d] of mem) assert.ok(await mix.slots.stored(fresh, 0, n - 1, d), `mix ${n}`);
});
