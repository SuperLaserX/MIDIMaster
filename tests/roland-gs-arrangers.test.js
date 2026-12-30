// Roland's arrangers built from their owner's manuals: E-15, E-35, E-70, RA-90, G-600, RA-800, EM-2000 and the styles of the G-1000.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SC as G600 } from '../js/devices/defs/roland-g600.js';
import { SC as RA800 } from '../js/devices/defs/roland-ra800.js';
import { SC as EM } from '../js/devices/defs/roland-em2000.js';
import { SC as G8 } from '../js/devices/defs/roland-g800.js';
import { SC as G1 } from '../js/devices/defs/roland-g1000.js';
import { RA800_STYLES, G1000_STYLES } from '../js/devices/defs/roland-gs-styles.js';

const ctx = { deviceId: 0x10, data: {}, loaded: new Set() };
const flat = (x) => (typeof x[0] === 'number' || x instanceof Uint8Array ? [x] : [...x].flatMap(flat));
const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
const tones = (sc, map) => { const l = []; for (let pc = 0; pc < 128; pc++) for (let b = 0; b < 128; b++) { const n = sc.toneName(map, b, pc); if (n) l.push(`${pc + 1}/${b} ${n}`); } return l; };
const hex = (m) => flat(m).map((x) => Buffer.from(x).toString('hex'));

for (const [id, banks] of [['roland-e15', [0]], ['roland-e35', [0, 127]], ['roland-e70', [0, 127]], ['roland-ra90', [0, 127]]]) test(`${id}: the GS module of 1991`, async () => {
  const def = await load(id), GS = def._GS;
  assert.equal(def.fromDocs, true); assert.equal(def.probe, undefined);
  for (let pc = 0; pc < 128; pc++) for (let b = 0; b < 128; b++) { const known = GS.TONE_OPTIONS.some(([v]) => v === (b << 8 | pc)); assert.equal(known, banks.includes(b), `${b} ${pc}`); }
  const parts = def.objects[0], sent = [], api = { ctx, send: (m) => sent.push(...flat(m)), confirm: async () => true };
  assert.deepEqual(parts.actions.map((a) => a.label), ['GS reset', 'Leave GS mode']);
  for (const a of parts.actions) await a.run(api);
  // the two messages as the manual prints them
  assert.deepEqual(hex(sent), ['f04110421240007f0041f7', 'f04110421240007f7f42f7']);
  // one part setting out, and the page back from the demo unit
  const unit = def.simulate(), p = parts.params.find((x) => x.label === 'Level'), d = Uint8Array.from(parts.init());
  flat(parts.sendParam ? parts.sendParam(p, 77, d, ctx) : p.send(77, ctx, d)).forEach((x) => unit.handle(Uint8Array.from(x)));
  const client = { request: async (raw, { collect }) => { (unit.handle(Uint8Array.from(raw)) ?? []).forEach((r) => collect({ raw: Uint8Array.from(r) }, Uint8Array.from(r))); } };
  const back = await parts.fetch({ ctx, g: { client, objectData: {}, loadedKeys: new Set() }, send: () => {}, setData: () => {} });
  assert.equal(back[p.offset], 77);
});

test('tone maps and drum sets against the G-800 and G-1000', () => {
  for (const m of [1, 2]) assert.deepEqual(tones(RA800, m), tones(G8, m));
  for (const m of [1, 2, 3]) assert.deepEqual(tones(EM, m), tones(G1, m));
  assert.deepEqual(tones(G600, 1), tones(G8, 1));
  const a = tones(G600, 2), b = tones(G8, 2);
  assert.deepEqual(a.filter((x) => !b.includes(x)), ['24/17 DetunedAcc2']); assert.deepEqual(b.filter((x) => !a.includes(x)), ['22/17 DetunedAcc2']);
  assert.deepEqual([G600, RA800, EM].map((s) => s.KITS[1].find((k) => k.pc === 51).name), ['ORIENTAL', 'ARABIC', 'ORIENTAL']);
  assert.deepEqual([G600, RA800].map((s) => s.KITS[0].length), [10, 9]);
});

test('styles', async () => {
  for (const [id, styles, name, at] of [['roland-ra800', RA800_STYLES, 'A88 SwCombo', [12, 8]], ['roland-g1000', G1000_STYLES, 'B88 P Waltz', [18, 8]], ['roland-em2000', G1000_STYLES, 'A28 Progress', [2, 38]]]) {
    const def = await load(id), o = def.objects[0];
    assert.equal(styles.length, 128); assert.deepEqual(styles.find(([n]) => n === name).slice(1), at);
    assert.deepEqual(def.objects.map((x) => x.key), ['arranger', 'gsParts', 'gsDrums', 'gsSystem']);
    const i = styles.findIndex(([n]) => n === name), d = o.init(), p = (k) => o.params.find((x) => x.key === k);
    d[p('style').offset] = i; d[p('section').offset] = 4;
    const m = p('style').send(i, ctx, d);
    assert.deepEqual(m, [[0xb9, 0, at[0]], [0xb9, 0x20, at[1]], [0xc9, 0x40]]);
    // the unit's own selection comes back on the page, and the GS pages still answer
    const u = def.simulate(); m.forEach((x) => u.handle(Uint8Array.from(x)));
    assert.equal(u.state.arranger[p('style').offset], i); assert.equal(u.state.arranger[p('section').offset], 4);
  }
  assert.equal((await load('roland-g600')).objects.length, 3);
});
