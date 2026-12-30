// The JD-990 editor against the unit's own OS, run in an emulator (tools/roland/jd990/): what its receiver keeps and what its
// LCD shows decide. Skipped without re/roland/jd/ (ROM images, the unit's memory and the texts read off the LCD).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-jd990.js';
import { JD990_TEXTS as TX, JD990_PATCHES, JD990_PERFORMANCES, JD990_RHYTHMS } from '../js/devices/defs/roland-jd990-fw.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { asList } from '../js/devices/generic/objects.js';
import { step } from './helpers/random.js';

const DIR = new URL('../re/roland/jd/', import.meta.url);
const ready = existsSync(new URL('../tools/roland/jd990/sysex.mjs', import.meta.url)) && ['factory990_1.05.nv', 'factory990_1.00.nv', 'card990.bin', 'extra990.json', 'texts990_patch.json', 'texts990_perf.json', 'texts990_special.json', 'texts990_system.json'].every((f) => existsSync(new URL(f, DIR)));
const emu = { skip: !ready && 're/roland/jd is missing' };
const { messages, nvOf, read, send } = ready ? await import('../tools/roland/jd990/sysex.mjs') : {};
const { Jd990 } = ready ? await import('../tools/roland/jd990/machine.mjs') : {};
const json = (f) => JSON.parse(readFileSync(new URL(f, DIR)));
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); assert.equal(a.length, b.length, msg); };

function unit({ version = '1.05', card = null } = {}) { const m = new Jd990({ version, nvram: readFileSync(nvOf(version)), ...(card ? { card, cardSwitches: 3 } : {}) }); m.run(4000); m.out.length = 0; return m; }
const feed = (m, d) => send(m, Array.from(d), 100);
const push = (m, msgs) => { for (const x of asList(msgs)) feed(m, x); };
/** The emulator as the device behind the editor's own client. */
function connect(m) {
  const handle = (d) => { m.out.length = 0; feed(m, d); return messages(m.out).filter((x) => x[0] === 0xf0).map((x) => Uint8Array.from(x)); };
  const t = new LoopbackTransport({ id: 'roland-jd990', model: 'JD-990', sysex: '41' }, { ...def, simulate: () => ({ handle }) });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1500 });
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: { patch: new Map() }, settings: {} };
  const api = { g: { client, demo: true }, ctx, send: (out) => { for (const b of asList(out)) client.send(Uint8Array.from(b)); }, toast() {}, refresh() {} };
  return { api, ctx, client };
}
let seed = 7;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
/** Valid random data; the key ranges, the voices and the parts' patches as they are. */
function random(built, init) {
  const d = init();
  for (const p of built.params) if (!/^Tone . (low|high)$|voices$|^Patch$|^Mode$/.test(p.label)) writeParam(d, p, p.group === 'Name' ? 32 + rnd(94) : p.min + rnd(p.max - p.min + 1));
  return d;
}
const ctx = { deviceId: 0x10, channel: 0 };

test('every parameter at both ends of its range: the OS keeps exactly the value', emu, () => {
  let n = 0;
  const check = (built, init, base, mode, skip = () => false) => {
    const m = unit(); const s = T.R.defaults(T.sysBuilt); s[0] = mode; push(m, [par(T.sysBuilt, 'common', 'Mode').send(mode, ctx, s)]);
    for (const end of ['min', 'max']) {
      const d = init();
      push(m, (built === T.rhythmBuilt ? T.RK : T.R).writeParts(built, d, 0x10));
      for (const p of built.params) {
        if (skip(p)) continue;
        writeParam(d, p, p[end]); assert.equal(readParam(d, p), p[end]);
        send(m, Array.from(p.send(p[end], ctx, d)), 60); n++;
      }
      same(read(m, base, d.length), d, `${end} at ${base.toString(16)}`);
    }
  };
  T.setPatchTarget('patch'); T.setTarget('temp');
  check(T.patchBuilt, T.initPatch, T.T(3), 0);
  check(T.perfBuilt, T.initPerf, T.T(1), 1, (p) => p.label === 'Patch' || /voices$/.test(p.label));
  check(T.sysBuilt, () => T.R.defaults(T.sysBuilt), T.T(0), 0, (p) => p.label === 'Mode');
  // the 61 keys are alike: the first, one in the middle and the last
  check(T.rhythmBuilt, T.initRhythm, T.T(4), 2, (p) => /^k/.test(p.section) && !['k36', 'k67', 'k96'].includes(p.section));
  T.setPatchTarget('p3');
  check(T.patchBuilt, T.initPatch, T.partBase(3), 1, (p) => p.section !== 't2');
  T.setPatchTarget('patch');
  assert.ok(n > 2000, `${n} values`);
});

test('value texts: the editor shows what the LCD shows, for every value', emu, () => {
  const plain = (s) => String(s).replace(/ +/g, ' ').trim();
  const NAMES = { Modulation: 'MOD', Aftertouch: 'AFTER', Expression: 'EXP', Breath: 'BREATH', 'Pitch Bend': 'P.BEND', Foot: 'FOOT' };
  let n = 0; const wrong = [];
  for (const [area, built, init] of [['system', T.sysBuilt, () => T.R.defaults(T.sysBuilt)], ['perf', T.perfBuilt, T.initPerf], ['patch', T.patchBuilt, T.initPatch], ['special', T.rhythmBuilt, T.initRhythm]]) {
    const params = new Map(built.params.map((p) => [p.offset, p]));
    for (const [k, pages] of Object.entries(json(`texts990_${area}.json`))) {
      const p = params.get(Number(k));
      // two-byte values are compared below; structures are drawn, orders have their own test
      if (!p || p.size === 2 || p.group === 'Name' || p.group === 'Structure' || p.bits || /^Sequence/.test(p.label)) continue;
      for (const { lo, texts, label } of pages) {
        if (label === '---' || (label === 'Time' && !/time/i.test(p.label)) || label === 'FX CTRL') continue; // a neighbour that changes with it
        if (area === 'patch' && p.section === 'effects' && p.control === 'switch') continue; // an effect that is off is not in the drawing
        texts.forEach((s, i) => {
          const v = lo + i;
          if (v < p.min || v > p.max) return;
          const d = init(); writeParam(d, p, v);
          const view = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p;
          const mine = plain(view.options ? view.options.find(([x]) => x === v)?.[1] : formatParam(view, v)); n++;
          let lcd = plain(s).replace(/ \[ ?[-+]?\d+cent\]$/, '');
          if (/^Tone control source/.test(p.label)) lcd = NAMES[lcd] ?? lcd;
          if (mine.endsWith('-1') && lcd === mine.slice(0, -2)) lcd = mine; // the LCD's own sign for octave -1
          if (mine !== lcd) wrong.push(`${area} ${k} ${p.label}: ${v} shows "${lcd}", editor "${mine}"`);
        });
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${n}`);
  assert.ok(n > 15000, `${n} texts`);
  // the tables read separately: taps, reverb times by type, tone delays by mode, the orders
  const extra = json('extra990.json');
  const d = T.initPatch();
  const show = (p, v) => { writeParam(d, p, v); const w = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; return formatParam(w, v); };
  for (const tap of ['center', 'left', 'right']) { const p = par(T.patchBuilt, 'effects', `Delay ${tap} tap`); for (let v = p.min; v <= p.max; v++) assert.equal(show(p, v), extra.tap[0][v]); }
  TX.REVERB.forEach((_, type) => { writeParam(d, par(T.patchBuilt, 'effects', 'Reverb type'), type); const p = par(T.patchBuilt, 'effects', 'Reverb time'); for (let v = 0; v <= p.max; v++) assert.equal(show(p, v), extra.reverb[type][v], `reverb ${type} ${v}`); });
  for (let mode = 0; mode < 5; mode++) { writeParam(d, par(T.patchBuilt, 't0', 'Tone delay mode'), mode); const p = par(T.patchBuilt, 't0', 'Tone delay time'); for (let v = 0; v <= p.max; v++) assert.equal(show(p, v), extra.toneDelay[mode][v], `tone delay ${mode} ${v}`); }
  const texts = json('texts990_patch.json');
  const order = (l) => l.map((s) => s.replace(/Dist\./g, 'Distortion').trim().split(/ +/).join(' > '));
  assert.deepEqual(T.SEQ_A, order(texts[0x45][0].texts)); assert.deepEqual(T.SEQ_B, order(texts[0x5b][0].texts));
  assert.deepEqual([JD990_PATCHES, JD990_PERFORMANCES, JD990_RHYTHMS].map((l) => l.map((s) => s.trim())), [extra.patches, extra.perfs, extra.rhythms].map((l) => l.map((s) => s.trim())));
});

for (const version of ['1.05', '1.00']) test(`through the editor's client, OS ${version}: modes, reading, storing, presets, a card`, emu, async () => {
  const m = unit({ version, card: Uint8Array.from(readFileSync(new URL('card990.bin', DIR))) });
  const { api, ctx: c } = connect(m);
  const [sys, patch, perf, rhythm] = ['system', 'patch', 'performance', 'rhythm'].map(obj);
  const mode = () => read(m, 0, 1)[0];
  T.setPatchTarget('patch'); T.setTarget('temp');
  c.data.system = await sys.fetch(api); c.loaded.add('system');
  await patch.fetch(api); assert.equal(mode(), 0);
  // every memory: store, read back, play, and send to what is playing
  const mine = random(T.patchBuilt, T.initPatch);
  for (const bank of [0, 1]) { api.send(patch.slots.store(bank, 63, c, mine)); same(await patch.slots.fetch(api, bank, 63), mine, `patch bank ${bank}`); }
  await patch.slots.play(api, 1, 63); same(await patch.fetch(api), mine, 'played from the card');
  const preset = await patch.slots.fetch(api, 2, 5); assert.equal(patch.name(preset).trim(), JD990_PATCHES[5]);
  const last = await patch.slots.fetch(api, 3, 63); assert.equal(patch.name(last).trim(), JD990_PATCHES[127]);
  const other = random(T.patchBuilt, T.initPatch);
  api.send(patch.sendAll.build(other, c)); same(await patch.fetch(api), other, 'temporary patch');
  // performances
  const setup = random(T.perfBuilt, T.initPerf);
  let p = await perf.fetch(api); assert.equal(mode(), 1, 'the performance page switches the mode');
  api.send(perf.sendAll.build(setup, c)); p = await perf.fetch(api); same(p, setup, 'temporary performance');
  c.data.performance = p; c.loaded.add('performance');
  for (const bank of [0, 1]) { api.send(perf.slots.store(bank, 15, c, setup)); same(await perf.slots.fetch(api, bank, 15), setup, `performance bank ${bank}`); }
  if (perf.slots.recall(0, 0, c)) { for (const [b, i] of [[2, 0], [3, 15], [0, 2]]) { const got = await perf.slots.fetch(api, b, i); if (b > 1) assert.equal(perf.name(got).trim(), JD990_PERFORMANCES[(b - 2) * 16 + i]); } }
  // the patch page follows the unit, and edits the part's copy
  p = c.data.performance = await perf.fetch(api);
  if (version === '1.05') await patch.fetch(api); else await assert.rejects(patch.fetch(api), /edit it in Patch mode/);
  assert.equal(patch.target.value(), 'p0');
  patch.target.set('p2'); await patch.slots.play(api, 2, 77 & 63);
  if (version === '1.05') {
    assert.equal(patch.name(await patch.fetch(api)).trim(), JD990_PATCHES[13]);
    api.send(patch.sendAll.build(mine, c)); same(await patch.fetch(api), mine, 'patch of part 3');
  } else { // this OS sends the start of its memory for a part's patch: the stored patch is read instead
    await assert.rejects(patch.fetch(api), /cannot send the patch of a part/);
    await patch.slots.play(api, 1, 63); same(await patch.fetch(api), mine, 'as stored on the card');
    const named = Uint8Array.from(mine); patch.setName(named, 'Written'); api.send(patch.sendAll.build(named, c)); await perf.fetch(api);
    assert.equal(Buffer.from(m.mem.slice(0x8cd90 + 2 * 486, 0x8cd90 + 2 * 486 + 7)).toString(), 'Written', 'writing arrives');
  }
  assert.equal(mode(), 1);
  // rhythm sets, 61 keys
  const kit = random(T.rhythmBuilt, T.initRhythm);
  c.data.system[0] = 1; api.send(rhythm.sendAll.build(kit, c)); same(await rhythm.fetch(api), kit, 'the set of part 8'); assert.equal(mode(), 1, 'the mode stays');
  for (const bank of [0, 1]) { api.send(rhythm.slots.store(bank, 0, c, kit)); same(await rhythm.slots.fetch(api, bank, 0), kit, `rhythm set bank ${bank}`); }
  for (const bank of [2, 3]) assert.equal(rhythm.name(await rhythm.slots.fetch(api, bank, 0)).trim(), JD990_RHYTHMS[bank - 2]);
  assert.equal(mode(), 2);
  rhythm.target.set('int'); same(await rhythm.fetch(api), kit, 'the internal set'); rhythm.target.set('temp');
  // a chosen target switches the mode back
  patch.target.set('patch'); await patch.fetch(api); assert.equal(mode(), 0);
  const s = random(T.sysBuilt, () => T.R.defaults(T.sysBuilt)); api.send(sys.sendAll.build(s, c)); same((await sys.fetch(api)).slice(1), s.slice(1), 'system');
});

test('without a card: said clearly; program changes off: said too; the presets\' waves and lists', emu, async () => {
  const m = unit(); const { api, ctx: c } = connect(m); const patch = obj('patch');
  T.setPatchTarget('patch');
  c.data.system = await obj('system').fetch(api); c.loaded.add('system');
  await assert.rejects(patch.slots.fetch(api, 1, 0), /DATA card/);
  const p = par(T.sysBuilt, 'common', 'Rx program change'); writeParam(c.data.system, p, 0); push(m, [p.send(0, c, c.data.system)]);
  await patch.fetch(api);
  await assert.rejects(patch.slots.fetch(api, 2, 9), /Rx program change/);
});

test('complete dump: every request answered, split into its sounds; the simulator answers the same way', emu, () => {
  const m = unit({ card: Uint8Array.from(readFileSync(new URL('card990.bin', DIR))) }); const sim = T.simulate({ card: true });
  for (const r of def.requests) {
    const reqs = r.bytes(ctx); const list = typeof reqs[0] === 'number' ? [reqs] : reqs;
    const real = []; const fake = [];
    for (const q of list) { m.out.length = 0; feed(m, q); real.push(...messages(m.out).filter((x) => x[0] === 0xf0)); fake.push(...sim.handle(Uint8Array.from(q))); }
    assert.ok(real.length, r.label);
    assert.deepEqual(fake.map((x) => [...x.slice(5, 9), x.length]), real.map((x) => [...x.slice(5, 9), x.length]), r.label);
    const items = def.libraryItems(real.map((x) => Uint8Array.from(x)));
    assert.equal(items.length, list.length, r.label);
    for (const it of items) assert.equal(obj(it.object).fromSyx(it.msgs).length, obj(it.object).size);
  }
});

test('factory sounds translate: exactly for a JD-990, playable through the shared model', emu, async () => {
  const m = unit(); const { api, ctx: c } = connect(m); const patch = obj('patch'); T.setPatchTarget('patch');
  c.data.system = await obj('system').fetch(api); c.loaded.add('system');
  for (let i = 0; i < 64; i += 3) {
    const d = await patch.slots.fetch(api, 0, i); const common = patch.toCommon(d);
    same(patch.fromCommon(common, patch.init()).data, d, 'exact');
    const { extra, ...plain } = common; assert.ok(extra);
    const b = patch.fromCommon(plain, patch.init()).data;
    for (const p of T.patchBuilt.params) { const v = readParam(b, p); assert.ok(v >= p.min && v <= p.max, `${p.label} ${v}`); }
    assert.deepEqual(patch.toCommon(b).osc.map((o) => [o.wave, o.coarse, o.fine]), common.osc.map((o) => [o.wave, o.coarse, o.fine]));
  }
  const rhythm = obj('rhythm'); const kit = await rhythm.slots.fetch(api, 0, 0);
  same(rhythm.fromCommon(rhythm.toCommon(kit), rhythm.init()).data, kit, 'rhythm set');
  const perf = obj('performance'); const set = await perf.slots.fetch(api, 0, 0);
  same(perf.fromCommon(perf.toCommon(set), perf.init()).data, set, 'performance');
});
