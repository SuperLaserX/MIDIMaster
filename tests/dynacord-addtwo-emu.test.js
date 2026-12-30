// The ADD-two editor against the unit's own OS 2.00 in the emulator (tools/dynacord). Skipped without the firmware or tools.
// All values of all settings: node tools/dynacord/check_addtwo.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/dynacord-addtwo.js';
import * as M from '../js/devices/defs/dynacord-addtwo-data.js';
import { step as nextSeed } from './helpers/random.js';

const url = (n) => new URL(`../tools/dynacord/${n}`, import.meta.url);
const T = fs.existsSync(url('check_addtwo.mjs')) ? await import(url('check_addtwo.mjs').href) : null;
const opts = { skip: T && (await import(url('addtwo_board.mjs').href)).present() ? false : 'no Dynacord firmware here' }, [mix, global, chain, sample] = def.objects;
let seed = 11; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
/** A mix with drums of its own on every channel, all settings any value they can have. */
function anyMix(name) {
  const d = M.emptyMix(name);
  for (const p of M.PARAMS) { const k = p.key.split('.')[1], l = p.options ? p.options.map(([v]) => v) : null, bias = p.bias || 0; M.write(d, p.part, k, l ? l[rnd(l.length)] : p.min + rnd(p.max - p.min + 1)); assert.ok(bias >= 0); }
  for (let c = 0; c < 16; c++) M.setDrumName(d, c, c === 6 ? '' : `${name.slice(0, 5)} ${c + 1}`);
  return d;
}
function apiOf(b) {
  const g = { ctx: { channel: 9, loaded: new Set(), names: {} } };
  const send = (l) => T.wire(b, l);
  return { g, ctx: g.ctx, send, request: async (m, match, map) => { const r = T.ask(b, m).find((x) => match(x)); if (!r) throw new Error('no answer'); return map(r); } };
}

test('ADD-two OS: every setting as its display shows it (ends and middle), single edits, settings and samples', opts, () => {
  const b = T.open();
  for (const r of [T.checkChannels(b, [0, 9], { some: true }), T.checkGlobal(b, { some: true })]) { assert.deepEqual(r.wrong, []); assert.ok(r.count > 300); }
  assert.deepEqual(T.checkEdits(b, (n) => rnd(n)), []);
  T.sendSample(b, M.upTo(1200).map((i) => (i % 50) * 300)); assert.deepEqual(T.checkSample(b).wrong, []);
});
test('ADD-two OS: mixes are stored with the drums of all sixteen channels, read back, and played', opts, async () => {
  const b = T.open(), api = apiOf(b), one = anyMix('FIRST KIT'), other = anyMix('OTHER');
  api.send(mix.slots.store(0, 0, api.ctx, one)); assert.match(b.lcd(), /MIX 01.*FIRST KIT/);
  api.send(mix.slots.store(0, 49, api.ctx, other)); assert.ok(await mix.slots.stored(api, 0, 49, other)); assert.ok(await mix.slots.stored(api, 0, 0, one)); assert.ok(!M.heldAs(one, other));
  // program changes off and the chain on: looked up, changed for the moment and put back; the unit's own channel is used
  const set = M.initGlobal(), steps = M.initChain(); set[M.SET.programChange] = 0; set[M.SET.basic] = 4; steps[0] = 1; steps[1 + 50] = 9;
  api.send([...global.sendAll.build(set), chain.sendAll.build(steps)]);
  assert.ok(M.heldAs(other, await mix.slots.fetch(api, 0, 49)));
  assert.deepEqual(await global.fetch(api), set); assert.deepEqual(await api.request(chain.request(), chain.match, chain.decode), steps);
  await mix.slots.play(api, 0, 0); b.run(300); assert.match(b.lcd(), /MIX 01.*FIRST KIT/);
  assert.deepEqual(T.ask(b, M.message(M.CMD.askDrums)).map(M.drumsOf)[0].filter((n) => /^(FIRST|OTHER)/.test(n)).length, 30);
  // one drum name on two channels: the unit keeps the settings of the last, as the question says
  const two = M.initMix(); M.setDrumName(two, 0, 'SAME'); M.setDrumName(two, 12, 'SAME'); M.write(two, 0, 'ramp', 7); M.write(two, 12, 'ramp', 33);
  assert.deepEqual(M.clashes(two), ['SAME']); assert.match(mix.slots.storeQuestion(0, 3, api.ctx, two), /"SAME" is on several channels/);
  api.send(mix.slots.store(0, 3, api.ctx, two)); assert.ok(await mix.slots.stored(api, 0, 3, two)); const back = await mix.slots.fetch(api, 0, 3); assert.equal(M.read(back, 0, 'ramp'), 33);
});
test('ADD-two OS: the names, the complete dump, and the dump sent back to a unit just switched on', opts, async () => {
  const b = T.open(), api = apiOf(b), mem = new Map([1, 2, 3, 27, 50].map((n) => [n, anyMix(`KT${n}`)]));
  for (const [n, d] of mem) api.send(mix.slots.store(0, n - 1, api.ctx, d));
  const now = anyMix('UNSAVED'); api.send(mix.sendAll.build(now, api.ctx));
  const names = []; await mix.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names[26], 'KT27'); assert.equal(names[3], 'BLANK MIX'); b.run(300);
  const held = await mix.fetch(api); assert.deepEqual(held, now, 'the mix being played is put back');
  const on = M.initChain(); on[0] = 1; api.send([chain.sendAll.build(on)]);
  const results = [];
  for (const step of def.fullDump) { const messages = T.ask(b, step.bytes(api.ctx)).filter(step.accept); assert.ok(typeof step.expect === 'number' ? messages.length === step.expect : step.expect(messages), step.label); results.push({ step, messages, count: messages.length }); }
  def.afterFullDump({ results, send: (m) => api.send([m]) }); b.run(300);
  assert.deepEqual(await mix.fetch(api), now); assert.equal((await api.request(chain.request(), chain.match, chain.decode))[0], 1);
  const all = results.flatMap((r) => r.messages); assert.ok(all.every((m) => !def.skipOnSend(m) && !def.rewriteOnSend(m)));
  assert.equal(def.libraryItems(all).length, 53);
  const c = T.open(), fresh = apiOf(c); fresh.send(all.filter((m) => !M.chainOf(m)));
  for (const [n, d] of mem) assert.ok(await mix.slots.stored(fresh, 0, n - 1, d), `mix ${n}`);
});
test('ADD-two OS: samples are named and found by their numbers; an edit is heard at once, not on another page', opts, async () => {
  const b = T.open(), api = apiOf(b); T.sendSample(b, M.upTo(400).map((i) => (i % 40) * 500)); T.sendSample(b, M.upTo(400).map((i) => (i % 20) * 900));
  const names = []; await sample.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 2);
  const d = await sample.slots.fetch(api, 0, 1); api.g.ctx.loaded.add('sample'); M.sampleName.set(d, 'Rim'); api.send([sample.nameField.send(d, api.ctx)]); assert.equal(M.sampleName.get(await sample.fetch(api)), names[0]); assert.equal(M.sampleName.get(await sample.slots.fetch(api, 0, 1)), 'Rim');
  // the pitch the sound chip is given (command A5) for one key, before and after an edit
  const e = M.initMix(); M.write(e, 0, 'softSample', 3); api.send(mix.sendAll.build(e)); b.run(300);
  const hit = () => { let v = 0, got = null; b.log = (rw, a, x) => { if (rw !== 'w') return; if (a === 0xe20005) v = (x << 8) | (v & 255); if (a === 0xe20007) v = (v & 0xff00) | x; if (a === 0xe2000f && x === 0xa5 && got === null) got = v; }; b.midi([0x90, 36, 100]); b.run(40); b.log = null; b.midi([0x80, 36, 0]); b.run(500); return got; };
  const low = hit(), p = M.PARAMS.find((q) => q.key === 'c1.semitone'); M.write(e, 0, 'semitone', 0); api.send(mix.sendParam(p, 0, e)); b.run(100); assert.equal(hit(), 2 * low);
  M.write(e, 0, 'semitone', 7); b.w8(0x40d482, 5); api.send(mix.sendParam(p, 0, e)); b.w8(0x40d482, 0); b.run(100); assert.equal(hit(), 2 * low);
});