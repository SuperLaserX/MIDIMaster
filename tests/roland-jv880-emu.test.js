// The JV-880 editor against the unit's own OS v1.0.1, run in an emulator (tools/roland/jv880/): what its receiver keeps and
// what its LCD shows decide. Skipped without re/roland/jv880/ (ROM images and the texts read off the LCD).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-jv880.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { asList } from '../js/devices/generic/objects.js';

const DIR = new URL('../re/roland/jv880/', import.meta.url);
const ready = existsSync(new URL('rom/jv880_rom2_1.0.1.bin', DIR)) && existsSync(new URL('factory.nv', DIR)) && existsSync(new URL('texts.json', DIR));
const emu = { skip: !ready && 're/roland/jv880 is missing' };
const { JV880 } = ready ? await import('../tools/roland/jv880/machine.mjs') : {};
const { take } = ready ? await import('../tools/roland/jv880/sysex.mjs') : {};
const obj = (k) => def.objects.find((o) => o.key === k);
const start = ({ card = false, nvram = readFileSync(new URL('factory.nv', DIR)), gap = 640 } = {}) => {
  const m = new JV880({ nvram, rxGap: gap });
  if (card) { m.card.set(typeof card === 'object' ? card : readFileSync(new URL('card.bin', DIR))); m.cardIn = true; }
  return m.boot(9e6);
};
/** The emulator as the device behind the editor's own client. */
function connect(m, settings = {}) {
  const sent = [];
  const handle = (d) => {
    sent.push(Array.from(d));
    m.out = []; m.midi(Array.from(d), 0);
    if (d[0] === 0xf0 && d[4] === 0x11) for (let i = 0; i < 80 && m.out.at(-1) !== 0xf7; i++) m.run(20000);
    else m.run(40000 + def.gapAfter(d) * 2000); // 2 million instructions a second, with the editor's own pause
    return take(m);
  };
  const t = new LoopbackTransport({ id: 'roland-jv880', model: 'JV-880', sysex: '41' }, { ...def, simulate: () => ({ handle }) });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1500 });
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: { patch: new Map() }, settings };
  const api = { g: { client, demo: true, setBusy() {}, host: { device: { update: (v) => Object.assign(settings, v) } } }, ctx, send: (out) => { for (const b of asList(out)) client.send(Uint8Array.from(b)); }, toast() {}, refresh() {} };
  return { api, ctx, client, sent };
}
const push = (m, msgs, after = 200000) => m.midi(msgs.flatMap((x) => Array.from(x)), after);
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); };
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Valid random data: every parameter anywhere in its range, inside the unit's own limits. */
function random(built, fixed = {}) {
  const d = T.R.defaults(built);
  for (const p of built.params) {
    if (/^Voice reserve/.test(p.label)) { writeParam(d, p, rnd(4)); continue; }
    if (p.group === 'Name') { writeParam(d, p, 32 + rnd(94)); continue; }
    if (/Velocity range|key range/.test(p.label)) { writeParam(d, p, /low/.test(p.label) ? rnd(60) : 60 + rnd(68)); continue; }
    writeParam(d, p, fixed[p.label]?.(p) ?? p.min + rnd(p.max - p.min + 1));
  }
  return d;
}

test('every parameter at both ends of its range: the OS keeps exactly the value', emu, async () => {
  const m = start();
  const { api, ctx } = connect(m);
  let n = 0;
  const check = async (o, built, blocks, skip = () => false) => {
    for (const k of blocks) {
      const part = built.parts[k];
      const one = { ...built, parts: [part], size: part.offset + part.size };
      const params = built.params.filter((p) => p.offset >= part.offset && p.offset < part.offset + part.size && !skip(p));
      const orig = await T.R.fetchParts(api, one);
      const full = new Uint8Array(built.size); full.set(orig);
      for (const p of params) {
        const dyn = p.dynamic?.(full, ctx) || {};
        for (const v of [dyn.min ?? p.min, dyn.max ?? p.max]) {
          const d = Uint8Array.from(full);
          writeParam(d, p, v);
          push(m, asList(p.send(v, ctx, d)), 60000);
          const back = await T.R.fetchParts(api, one);
          assert.equal(readParam(back, p), v, `${o} ${p.section} ${p.label} = ${v}`);
          n++;
        }
        push(m, asList(p.send(0, ctx, full)), 60000);
      }
      same(await T.R.fetchParts(api, one), orig, `${o} block ${k}: nothing else changed`);
    }
  };
  await check('patch', T.patchBuilt, [0, 1, 4]);
  T.patchTarget.key = 'p6'; T.patchTarget.base = T.partBase(6);
  await check('patch of part 7', T.patchBuilt, [0, 2]);
  T.patchTarget.key = 'patch'; T.patchTarget.base = T.PATCH_BASE;
  await check('performance', T.perfBuilt, [0, 1, 7, 8], (p) => p.section === 'p7' && p.label === 'Patch');
  await check('rhythm', T.rhythmBuilt, [0, 60]);
  await check('system', T.sysBuilt, [0], (p) => p.label === 'Panel mode');
  assert.ok(n > 1400, `${n} values`);
});

test('every value shows as on the unit\'s LCD', emu, async () => {
  const { tokens } = await import('../tools/roland/jv880/tokens.mjs');
  const S = { system: [T.sysBuilt, 0, 's'], perfCommon: [T.perfBuilt, 0, 'c'], part: [T.perfBuilt, 1, 'p0'], patchCommon: [T.patchBuilt, 0, 'c'], tone: [T.patchBuilt, 1, 't0'], note: [T.rhythmBuilt, 0, 'k36'] };
  const ctx = { names: { patch: new Map() }, settings: {} };
  const norm = (s) => s.replace('LF0', 'LFO').replace(/^:/, '').replace(/\s+/g, ' ').trim().replace(/^([+-]|L)?0+(?=\d)/, '$1').replace(/^[+-]0$/, '0');
  let n = 0;
  const seen = new Set();
  for (const [where, x] of Object.entries(tokens())) {
    const [block, off] = where.split('/');
    const [built, k, key] = S[block];
    const p = built.params.find((q) => q.key === `${key}_${off}`);
    assert.ok(p, where);
    seen.add(where);
    for (const [v, text] of x.vals) {
      const d = T.R.defaults(built);
      writeParam(d, p, v);
      const now = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      let ours = now.options?.find(([y]) => y === v)?.[1] ?? now.format?.(v) ?? String(v);
      let lcd = norm(text);
      if (/waveform|curve/.test(p.label)) lcd = lcd.slice(0, 4).replace(/[^\w]/g, ''); // a drawing of the wave follows the name
      if (block === 'part' && off === '34') lcd = { MN: 'MAIN', SB: 'SUB', PAT: 'PATCH' }[lcd];
      if (block === 'part' && off === '23') ours = ours.slice(0, 3);
      if (block === 'note' && off === '4' && v < 12) lcd = `${/#/.test(ours) ? ours.slice(0, 2) : ours[0]}-1`; // the LCD has one symbol for -1
      assert.equal(norm(ours), lcd, `${where} ${p.label} ${v}`);
      n++;
    }
    assert.ok(k >= 0);
  }
  // what the unit has no screen for: names, the JV-80 bytes, and the fields listed here (their texts are in the owner's manual)
  const rest = Object.entries(S).flatMap(([b, [built, k, key]]) => built.params.filter((p) => p.key.startsWith(`${key}_`) && p.offset < built.parts[k].offset + built.parts[k].size && !seen.has(`${b}/${p.key.split('_')[1]}`) && p.group !== 'Name' && p.group !== 'JV-80 settings').map((p) => `${b} ${p.label}`))
    .filter((x) => !/^system (Part|Patch mode) /.test(x) && !/reserve part [2-8]/.test(x));
  assert.deepEqual(rest.sort(), ['note Wave group', 'patchCommon Bend', 'system Panel mode', 'system Patch receive channel', 'tone Tone switch', 'tone Wave group'].filter((x) => rest.includes(x)));
  assert.ok(n > 14000, `${n} texts`);
});

test('whole objects: temporary areas, internal memory and data card keep every byte, also after a power cycle', emu, async () => {
  const m = start({ card: true });
  const { api, ctx } = connect(m);
  const wave = { Wave: () => rnd(129), 'Wave group': () => 0 };
  const patch = random(T.patchBuilt, wave);
  const rhythm = random(T.rhythmBuilt, wave);
  const perf = random(T.perfBuilt, { Patch: (p) => (p.section === 'p7' ? 128 : rnd(256)) });
  const system = random(T.sysBuilt, { 'Panel mode': () => 0, 'Reverb switch': () => 0, 'Chorus switch': () => 0, 'Rx program change': () => 1, 'Rx program bank select': () => 1 });
  // back to back at the speed of the cable
  push(m, asList(obj('patch').sendAll.build(patch, ctx)));
  push(m, asList(obj('performance').sendAll.build(perf, ctx)), 1e6);
  push(m, asList(obj('rhythm').sendAll.build(rhythm, ctx)), 1e6);
  same(await T.R.fetchParts(api, T.patchBuilt), patch, 'temporary patch');
  same(await T.R.fetchParts(api, T.perfBuilt), perf, 'temporary performance');
  same(await T.R.fetchParts(api, T.rhythmBuilt), rhythm, 'temporary rhythm set');
  push(m, asList(obj('system').sendAll.build(system, ctx)), def.gapAfter(obj('system').sendAll.build(system, ctx)[0]) * 2000);
  same(await T.R.fetchParts(api, T.sysBuilt), system, 'system');
  for (const bank of [0, 1]) {
    push(m, obj('patch').slots.store(bank, 63, ctx, patch));
    push(m, obj('performance').slots.store(bank, 15, ctx, perf));
    push(m, obj('rhythm').slots.store(bank, 0, ctx, rhythm), 1e6);
  }
  const m2 = start({ nvram: m.nvram.slice(), card: m.card.slice() });
  const b = connect(m2);
  for (const bank of [0, 1]) {
    same(await T.R.fetchParts(b.api, T.patchBuilt, T.memPatch(bank, 63)), patch, `patch in bank ${bank}`);
    same(await T.R.fetchParts(b.api, T.perfBuilt, T.memPerf(bank, 15)), perf, `performance in bank ${bank}`);
    same(await T.R.fetchParts(b.api, T.rhythmBuilt, T.memRhythm(bank)), rhythm, `rhythm set in bank ${bank}`);
  }
  system[4] = 1; system[5] = 1; // the unit switches reverb and chorus on at every power-on
  same(await T.R.fetchParts(b.api, T.sysBuilt), system, 'system after a power cycle');
});

test('slots: play, edit and names through the editor; a wrong channel and a missing card are noticed', emu, async () => {
  const m = start({ card: true });
  const { api, ctx } = connect(m);
  ctx.data.system = await obj('system').fetch(api); ctx.loaded.add('system');
  const patch = obj('patch'); const perf = obj('performance'); const rhythm = obj('rhythm');
  for (const [bank, i] of [[0, 0], [0, 63], [1, 1], [2, 0], [2, 63], [3, 0], [3, 63]]) {
    const d = await patch.slots.fetch(api, bank, i);
    const name = patch.slots.names(bank)?.[i] ?? (await patch.slots.fetchName(api, bank, i)).trim();
    assert.equal(patch.name(d).trim(), name, `patch ${bank} ${i}`);
    assert.match(m.lcd()[1] + (m.run(4e6), m.lcd()[1]), new RegExp(`${['I', 'C', 'A', 'B'][bank]}${String(i + 1).padStart(2, '0')}:`), 'the LCD shows it');
  }
  for (const [bank, i] of [[0, 15], [1, 2], [2, 0], [3, 15]]) {
    const d = await perf.slots.fetch(api, bank, i);
    assert.equal(perf.name(d).trim(), perf.slots.names(bank)?.[i] ?? (await perf.slots.fetchName(api, bank, i)).trim());
  }
  const sets = [];
  for (const bank of [0, 1, 2, 3]) { await rhythm.slots.play(api, bank); sets.push(readParam(await perf.fetch(api), T.perfBuilt.params.find((p) => p.section === 'p7' && p.label === 'Patch'))); }
  assert.deepEqual(sets, [0, 64, 128, 192]);
  // the unit on another channel than the editor thinks
  m.midi([0xf0, 0x41, 0x10, 0x46, 0x12, 0, 0, 0, 0x1e, 5, 0x5d, 0xf7], 200000);
  await assert.rejects(patch.slots.play(api, 2, 5), /did not select A06/);
  const bare = connect(start());
  bare.client.timeout = 200; bare.client.opts && (bare.client.opts.timeout = 200);
  await assert.rejects(patch.slots.fetchName(bare.api, 1, 0), /data card/);
});

test('complete dump: every request answered whole, restored to a blank unit byte for byte', emu, async () => {
  const m = start({ gap: 250 });
  const msgs = [];
  for (const label of def.fullDump) {
    const r = def.requests.find((x) => x.label === label);
    m.out = []; m.midi(r.bytes({ deviceId: 0x10 }), 0);
    for (let last = -1; m.out.length !== last;) { last = m.out.length; m.run(400000); }
    const got = take(m);
    assert.ok(got.length, label);
    msgs.push(...got.map((x) => Uint8Array.from(x)));
  }
  const items = def.libraryItems(msgs);
  const count = (o) => items.filter((x) => x.object === o).length;
  assert.deepEqual([count('system'), count('patch'), count('performance'), count('rhythm'), count(null)], [1, 65, 17, 1, 0]);
  assert.equal(items.find((x) => x.label === 'Internal patch I02').name.trim(), 'BrightGuitar');
  // to a unit with other contents
  const blank = new Uint8Array(0x8000).fill(0); blank.set(m.nvram.subarray(0, 0xb0));
  const t = start({ nvram: blank, gap: 640 });
  push(t, msgs, 2e6);
  same(t.nvram.slice(0xb0, 0x7264), m.nvram.slice(0xb0, 0x7264), 'memory');
  // each item opens in its page with the same bytes
  for (const it of items.slice(0, 12)) { const o = obj(it.object); const d = o.fromSyx(it.msgs); assert.equal(d.length, o.size); }
});

test('mode changes: what follows is not lost with the pause the editor makes', emu, async () => {
  const m = start();
  const { api, ctx } = connect(m);
  await T.R.fetchParts(api, T.patchBuilt); // a read first: the unit then needs longest
  const msg = def.templates[0].bytes({ deviceId: 0x10 });
  const patch = random(T.patchBuilt, { Wave: () => rnd(129), 'Wave group': () => 0 });
  m.midi(msg, 2000 * def.gapAfter(msg));
  push(m, obj('patch').slots.store(0, 9, ctx, patch), 1e6);
  same(await T.R.fetchParts(api, T.patchBuilt, T.memPatch(0, 9)), patch, 'the patch sent after the pause');
  assert.equal(def.gapAfter(T.sysBuilt.params[1].send(0, ctx, new Uint8Array(144))), 0, 'other settings need none');
});
