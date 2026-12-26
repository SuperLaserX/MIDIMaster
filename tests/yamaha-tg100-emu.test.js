// The TG100 editor against the unit's own operating system (VER=1.10) in an interpreter (skipped without it). Not a check on
// hardware. Runs for some minutes. TG_ALL=1 also changes every part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tg100Checks, obj, same, differ } from './helpers/yamaha-tg100.js';
import * as T from '../js/devices/defs/yamaha-tg100-common.js';
import def, { _test } from '../js/devices/defs/yamaha-tg100.js';

const E = await import('../tools/yamaha/tg100_emu.mjs').catch(() => null);
const opt = { skip: E?.haveRom() ? false : 'the TG100 image is not here (re/yamaha/tg100)' };
let started = null;

function begin(seed) {
  const m = new E.Tg100();
  if (started) m.back(started); else { m.ms(6000); started = m.keep(); }
  /** Send at MIDI speed with the editor's pause; the answers to a request. */
  const send = (b, expect = 1) => {
    m.out = [];
    m.rx[1].push(...b);
    m.ms(b.length * 0.32 + def.minGap);
    if (!T.parse(b)?.request) { m.ms(def.gapAfter(b)); return []; }
    const ends = () => m.out.filter((x) => x === 0xf7).length;
    for (let t = 0; t < 6000 && ends() < expect; t += 5) m.ms(5);
    const out = [];
    for (const x of m.out) { if (x >= 0xf8) continue; if (x === 0xf0) out.push([]); out.at(-1)?.push(x); }
    return out;
  };
  return { m, send, k: tg100Checks({ send }, seed) };
}
const some = (p) => p.part === undefined || process.env.TG_ALL || [0, 9, 15].includes(p.part);

test('TG100 OS: start values and live changes', opt, async () => {
  const { k } = begin();
  await k.start();
  for (const key of ['system', 'parts', 'voice', 'drums']) await k.live(key, some);
});

for (const mode of [0, 1, 2]) {
  test(`TG100 OS: mode ${mode}: Send all with random values, the complete dump and back`, opt, async () => {
    const { k } = begin(11 + mode + 3 * (Number(process.env.TG_SEED) || 0)); // other random values: TG_SEED=1, 2...
    await k.load('system');
    if (mode) await k.mode(mode);
    await k.load('parts');
    if (mode) { await k.live('system'); await k.live('parts', some); }
    _test.unit.voice = 63;
    for (const key of ['system', 'parts', 'drums', 'voice']) await k.sendAll(key);
    const { msgs, items } = k.dump();
    const last = items.find((i) => i.object === 'voice' && i.slot === 63);
    same('voice', obj('voice').fromSyx(last.msgs), await k.load('voice'));
    await k.restore(msgs, mode);
    _test.unit.voice = 0;
  });
}

test('TG100 OS: every preset voice, its name and its place', opt, async () => {
  const { k, m } = begin();
  await k.load('system'); await k.load('parts');
  const v = obj('voice');
  for (let i = 0; i < T.PRESETS.length; i++) {
    const [raw] = m && k.api ? [await v.slots.fetch(k.api, 1, i)] : [];
    assert.equal(T.nameOf(raw), T.PRESETS[i].trimEnd(), `preset ${i + 1}`);
  }
  same('voice', await k.load('voice'), await v.slots.fetch(k.api, 1, 191), 'the last copy');
});

test('TG100 OS: the display shows the names of the voices and kits', opt, async () => {
  const { k, m, send } = begin();
  const shown = () => m.text().replace(/[|]/g, '');
  await k.load('system');
  let n = 0;
  for (const bank of [T.BANK.GM, T.BANK.CM, T.BANK.DO]) for (let pgm = 0; pgm < 128; pgm++) {
    const name = T.voiceName(0, bank, pgm);
    if (!name) continue;
    send(T.message({}, T.PLACES.parts + T.PART_SIZE, [bank, pgm]));
    m.ms(60);
    assert.ok(shown().includes(name.trim()), `bank ${bank} program ${pgm + 1}: ${name} / ${m.text()}`);
    n++;
  }
  assert.ok(n > 250, `${n}`);
});

test('TG100 OS: what the unit does not answer or take, the simulator does not either', opt, async () => {
  const { k, send } = begin(), sim = def.simulate();
  const both = (b, what, n = 1) => { const a = send(b, n).map((x) => x.length), c = (sim.handle(Uint8Array.from(b)) ?? []).map((x) => x.length); assert.deepEqual(c, a, `${what}: ${b}`); };
  const ask = T.request({}, 0, 10);
  for (const [i, v] of [[1, 0x41], [2, 0x30], [3, 0x7b], [4, 0x4d], [9, 1], [12, 0x53], [15, 1], [29, 0]]) { const b = ask.with(i, v); assert.equal(send(b).length, 0, `byte ${i}`); if (i !== 15) assert.equal((sim.handle(Uint8Array.from(b)) ?? []).length, 0, `byte ${i}`); }
  both(T.request({}, 0x10, 48), 'two parts', 2);
  both(T.request({}, 0x190 + 16, 8), 'a name');
  both(T.versionRequest({}), 'the version');
  both(T.presetRequest({}, 191), 'the last preset');
  const vol = T.message({}, 0x17, [9]);
  for (const [i, v] of [[1, 0x41], [2, 0x20], [3, 0x26]]) { const b = vol.with(i, v); send(b); sim.handle(Uint8Array.from(b)); }
  same('parts', await k.load('parts'), sim.mem.parts);
});

test('TG100 OS: the simulator keeps what the unit keeps', opt, async () => {
  const { k, send, m } = begin(5), sim = def.simulate();
  const both = (b) => { sim.handle(Uint8Array.from(b)); send(b); };
  // left out: the pan and reverb of the drum notes, which the kits load, and the programs that C/M starts with
  const check = async (what, programs = true) => { for (const key of ['system', 'parts', 'drums']) { const of = (d) => d.filter((_, i) => (key === 'parts' ? programs || i % T.PART_SIZE !== 1 : key !== 'drums' || i % 3 === 0)); assert.equal(differ(key, of(await k.load(key)), of(sim.mem[key])), '', `${key}: ${what}`); } };
  for (const mode of [0, 1, 2]) {
    both(T.message({}, T.MODE_AT, [mode]));
    m.ms(100);
    await check(`mode ${mode}`, mode !== 2);
    for (const b of [[0xb0, 7, 9], [0xb2, 126, 1], [0xb2, 127, 0], [0xc3, 8], [0xc4, 127], [0xb4, 101, 0], [0xb4, 100, 0], [0xb4, 6, 12], [0xb5, 101, 0], [0xb5, 100, 2], [0xb5, 6, 50], [0xc9, 25]]) both(b);
    m.ms(60);
    await check(`controllers in mode ${mode}`, mode !== 2);
    for (let at = 2; at < T.PART_SIZE; at++) if (at !== 4 && at !== 5 && !(mode === 1 && at === T.MONO)) for (const v of [0, 1, 0x30, 0x45, 0x7f]) both(T.message({}, T.PLACES.parts + (7 + (at % 3)) * T.PART_SIZE + at, [v]));
    await check(`part bytes out of range in mode ${mode}`, mode !== 2);
    for (const at of [2, 5, 6, 8, 9, 11, 12]) for (const v of [0, 0x7f]) both(T.message({}, at, [v]));
    for (let i = 0; i < 3; i++) for (const v of [0, 5, 0x7f]) both(T.message({}, T.PLACES.drums + 30 + 3 * v % 90 + i, [v]));
    await check(`settings and drum bytes out of range in mode ${mode}`, mode !== 2);
  }
});
