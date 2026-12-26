// Factory presets of the Eventide H3000 / H3000SE / H3500 from the user's ROMs: reading them, editing them without a dump, Tiliqua mode.
// Made-up ROMs; the real ones only where they are (nothing of them is in here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import h3000 from '../js/devices/defs/eventide-h3000.js';
import se from '../js/devices/defs/eventide-h3000se.js';
import h3500 from '../js/devices/defs/eventide-h3500.js';
import * as F from '../js/devices/defs/eventide-h3000-format.js';
import { presetsIn, split, join } from '../js/devices/defs/eventide-h3000-firmware.js';
import { bodyOf, nameOf } from '../js/devices/defs/eventide-h3000-def.js';
import { eventideRecord as record, eventideRoms } from './helpers/eventide.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';

const all = { h3000, se, h3500 }, FILES = { h3000: 'Eventide/Eventide_H3000.zip', se: 'Eventide/Eventide H3000SE 2.16 with SV.zip', h3500: 'Eventide/H3500_DFX.zip' };
/** All factory presets of a model, made up: algorithm 107 with a mix of its own for each. */
const made = (T) => [...T.romNames].map(([n, name]) => { const d = T.startOf(107); d[0x20] = n % 90; return record(d, n, name); });
/** Two ROMs that hold them, in the order of the OS: bank 0 of both, bank 1 of both. */
function roms(list) {
  const k = 95, at = (i) => list.slice(i * k, (i + 1) * k), pages = [[], []];
  for (let i = 0; i * k < list.length; i++) pages[i & 1].push(at(i));
  while (pages[1].length < pages[0].length) pages[1].push([]);
  return eventideRoms(pages, Math.max(2, pages[0].length));
}
const api = (def) => { const out = []; return { out, ctx: { data: {}, deviceId: 0, channel: 0 }, send: (m) => out.push(...m), toast() {} }; };
const place = (T, n) => { const bank = Math.floor(n / 100); for (let i = 0; ; i++) if (T.at(bank, i) === n) return [bank, i]; };

for (const [key, def] of Object.entries(all)) {
  const T = def._test, want = { names: T.romNames, algs: T.M.algs };
  test(`${key}: reads made-up ROMs in any order, only a complete set`, () => {
    const list = made(T), files = roms(list).map((bytes, i) => ({ name: `ROM${i + 2}.bin`, bytes })), whole = presetsIn(files, want);
    assert.equal(split(whole).size, T.romNames.size);
    for (const r of list) assert.deepEqual(split(whole).get(F.numberOf((r[0] << 8) | r[1])), r);
    assert.deepEqual(presetsIn([...files, { name: 'PALS.jed', bytes: new Uint8Array(2909) }, { name: 'other.bin', bytes: new Uint8Array(0x10000).fill(255) }].reverse(), want), whole);
    assert.equal(presetsIn(files.slice(0, 1), want), null);
    assert.equal(presetsIn([], want), null);
    const bad = files.map((f) => ({ ...f, bytes: f.bytes.slice() })); bad[0].bytes[8 + 10] ^= 1; assert.equal(presetsIn(bad, want), null, 'a name the unit does not show');
  });

  test(`${key}: a number that is there twice: the first in the order of the OS`, () => {
    const list = made(T), n = F.numberOf((list[0][0] << 8) | list[0][1]), other = list[0].slice(), [a, b] = roms(list); other[0x20] ^= 1;
    let at = 0x4000 * (b.length / 0x4000 - 1); while (b[at] === 0xaa || (b[at + 2] << 8 | b[at + 3]) !== 0xffff) at += b[at + 2] << 8 | b[at + 3];
    b.set(other, at); assert.equal(split(presetsIn([{ name: 'ROM2', bytes: a }, { name: 'ROM3', bytes: b }], want)).get(n)[0x20], list[0][0x20]);
  });

  test(`${key}: a damaged entry is refused`, () => {
    const w = join(made(T)); assert.equal(split(w.slice(0, -5)), null); assert.equal(split(Uint8Array.of(1, 2, 3)), null); assert.equal(split(null), null);
    const x = w.slice(); x[6] = 0x7f; assert.equal(split(x), null);
  });

  test(`${key}: Edit takes a factory preset from the firmware, no dump needed`, async () => {
    const n = [...T.romNames.keys()].find((x) => !T.M.algs.includes(x)), [bank, i] = place(T, n), slots = T.program.slots;
    assert.match(slots.note(bank, {}), /DumpEdit.*Load from firmware/); assert.equal(T.factoryOf(n), null);
    T.firmware.use(join(made(T)));
    try {
      const a = api(def), d = await slots.fetch(a, bank, i);
      assert.deepEqual(a.out, T.recall(n, a.ctx)); assert.equal(nameOf(d), T.romNames.get(n)); assert.equal((d[0x1d] << 8) | d[0x1e], F.idOf(n)); assert.equal(d[0x20], n % 90);
      assert.match(slots.note(bank, {}), /from your firmware/);
      const sim = T.simulate(); for (const m of T.recall(n, a.ctx)) sim.handle(m); assert.deepEqual(Uint8Array.from(sim.state.current), bodyOf(d));
    } finally { T.firmware.clear(); }
    assert.equal(T.factoryOf(n), null);
  });

  test(`${key}: values of a factory preset beyond the dial stay as they are, a short record is completed`, () => {
    const p = T.params.find((x) => /^a107_/.test(x.key) && x.size === 1 && !x.options && x.min >= 0 && x.max < 200), n = [...T.romNames.keys()].find((x) => !T.M.algs.includes(x)), start = T.startOf(107);
    const with255 = () => { const d = T.startOf(107); d[p.offset] = 255; return d; };
    assert.equal(T.fit(with255())[p.offset], p.max);
    const list = made(T).map((r) => (F.numberOf((r[0] << 8) | r[1]) === n ? record(with255().subarray(0, start.length - 2), n, T.romNames.get(n)) : r));
    T.firmware.use(join(list));
    try {
      const d = T.factoryOf(n); assert.equal(d[p.offset], 255); assert.deepEqual(d.slice(start.length - 2, start.length), start.slice(-2)); assert.equal(F.lengthOf(d), start.length);
      const sent = F.parse(T.program.sendAll.build(d, { deviceId: 0 })[0]); assert.equal(sent.data[p.offset], 255);
      const y = d.slice(); y[p.offset] = 254; assert.equal(T.fit(y)[p.offset], p.max, 'other values are kept inside the range');
    } finally { T.firmware.clear(); }
    assert.equal(T.fit(with255())[p.offset], p.max);
  });

  const files = firmware(FILES[key]);
  test(`${key}: the maker's ROMs`, { skip: !files && NO_FIRMWARE }, async () => {
    const m = split(await T.firmware.read(files)); assert.equal(m.size, T.romNames.size);
    for (const [n, r] of m) { assert.equal(String.fromCharCode(...r.subarray(10, 25)).trimEnd(), T.romNames.get(n)); assert.ok(T.M.algs.includes(r[8])); }
    for (const a of T.M.algs) { const s = T.startOf(a), r = m.get(a); for (let i = 5; i < s.length; i++) if (i !== 0x1d && i !== 0x1e) assert.equal(r[i], s[i], `${a} at ${i}`); }
  });
}

test('Tiliqua mode: all factory presets can be edited once the firmware is loaded', async () => {
  const only = h3500.variant({ tiliqua: true }), T = h3500._test, slots = only.objects[0].slots, n = [...T.romNames.keys()].find((x) => x >= 800), [bank, i] = place(T, n);
  assert.ok(only.objects[0].actions.includes(h3500.firmware.action)); assert.ok(only.files.includes(h3500.firmware.file));
  assert.equal(slots.readable(bank), false); assert.match(slots.cannotRead(bank, i, { data: {} }), /Load from firmware/);
  await assert.rejects(() => slots.fetch(api(only), bank, i), /Load from firmware/);
  h3500.firmware.use(join(made(T)));
  try {
    assert.equal(slots.readable(bank), true); assert.equal(slots.cannotRead(bank, i, { data: {} }), null);
    const a = api(only), d = await slots.fetch(a, bank, i); assert.equal(nameOf(d), T.romNames.get(n)); assert.deepEqual(a.out, T.recall(n, a.ctx));
  } finally { h3500.firmware.clear(); }
});
