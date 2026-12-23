// ASM Hydrasynth: the editor's messages against each model's own OS 2.2.0, run in re/asm/emu (memory only).
// Skips without the images or the emulator (both stay on this computer).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { unit, present, list, bytes, hex } from './asm-hydrasynth-unit.js';
import explorer from '../js/devices/defs/asm-hydrasynth-explorer.js';
import desktop from '../js/devices/defs/asm-hydrasynth-desktop.js';
import keyboard from '../js/devices/defs/asm-hydrasynth-keyboard.js';
import deluxe from '../js/devices/defs/asm-hydrasynth-deluxe.js';
import { MULTI_PARAMS } from '../js/devices/defs/asm-hydrasynth-multi.js';
import * as X from '../js/devices/defs/asm-hydrasynth-codec.js';
import * as P from '../js/devices/defs/asm-hydrasynth-params.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { writeParam, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const MODELS = [['Explorer', explorer], ['Desktop', desktop], ['Keyboard', keyboard], ['Deluxe', deluxe]];
const CHANGES = Number(process.env.HYDRA_CHANGES ?? 400);
const word = (i) => `word ${i}${i >= 10 && i < 809 ? ` (parameter ${i - 10})` : i >= 883 ? ` (parameter ${i - 84})` : ''}`;
/** Words of a and b that differ, but for those listed: the slot number, and what only the unit's Save page fills in. */
const diff = (a, b, but = [1]) => { const o = []; for (let i = 0; i < X.PATCH; i += 2) if (!but.includes(i >> 1) && X.word(a, i) !== X.word(b, i)) o.push(`${word(i / 2)}: unit ${X.word(a, i)}, page ${X.word(b, i)}`); return o; };
const SAVE_PAGE = [1, 2, 11]; // category and colour of the edit buffer are read there, not here
/** The Deluxe leaves the second copy of the tempo to its Save page too, and drops the source of a route without a target. */
const edited = (unit, d, deluxe) => {
  const u = Uint8Array.from(unit);
  if (deluxe) for (let n = 0; n < 32; n++) if (!X.word(d, X.MATRIX.target + 2 * n)) X.setWord(u, X.MATRIX.source + 2 * n, X.word(d, X.MATRIX.source + 2 * n));
  return diff(u, d, deluxe ? [...SAVE_PAGE, 12] : SAVE_PAGE);
};

/** A sound with a value of its own in every parameter that is shown. */
function randomPatch(def, r) {
  const s = def.objects[0]; const d = s.init();
  for (const p of s.params) {
    const v = { ...p, ...(p.dynamic?.(d) ?? {}) };
    if (v.hidden) continue;
    const o = v.options?.map((x) => x[0]); const { min, max } = paramRange(v);
    writeParam(d, v, o ? o[Math.floor(r() * o.length)] : min + Math.floor(r() * (max - min + 1)));
  }
  s.setName(d, `Test ${Math.floor(r() * 1e6)}`);
  P.forget(d);
  return d;
}

/** The unit behind the app's own client; its answers come back as MIDI would bring them. */
function connect(u, def) {
  const t = new Emitter();
  let tail = Promise.resolve();
  t.output = {}; t.log = [];
  t.send = (m) => { t.log.push(Uint8Array.from(m)); tail = tail.then(() => u.send(m)).then(({ out }) => out.forEach((x) => t.emit(x[0] === 0xf0 ? 'sysex' : 'midi', x))); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); }); // generic/module.js
  const client = new DeviceClient(t, { minGap: 0, timeout: 4000 });
  const ctx = { channel: 0, names: {} };
  const g = { client, ctx, connected: true, transport: t, objectData: {} };
  const send = async (o) => { for (const m of list(o)) await client.send(m); await new Promise((r) => { setTimeout(r, 5); }); await tail; };
  return { t, client, send, api: { g, ctx, send } };
}

describe('the OS in the emulator', { concurrency: 4 }, () => { for (const [model, def] of MODELS) {
  const isDeluxe = model === 'Deluxe';
  const opt = { skip: !present(model) };
  const obj = (k) => def.objects.find((o) => o.key === k);

  test(`${model}: every change made here is what the OS holds afterwards`, opt, async () => {
    const u = await unit(model);
    try {
      const r = rng(20 + model.length); const s = obj('sound');
      const pool = s.params; let n = 0;
      for (let round = 0; round < 4; round++) {
        const d = round ? randomPatch(def, r) : s.init();
        assert.deepEqual(edited((await u.send(X.M.load(d), true)).edit, d, isDeluxe), [], `sound ${round} arrives whole`);
        for (let k = 0; k < CHANGES / 4; k++) {
          const p = pool[Math.floor(r() * pool.length)]; const v = { ...p, ...(p.dynamic?.(d) ?? {}) };
          if (v.hidden) continue;
          const o = v.options?.map((x) => x[0]); const { min, max } = paramRange(v);
          const x = o ? o[Math.floor(r() * o.length)] : min + Math.floor(r() * (max - min + 1));
          writeParam(d, v, x);
          const out = s.sendParam(p, x, d, { channel: 0 }); if (!out.length) continue;
          const { edit } = await u.send(out, true);
          // One-shot's third choice exists with the wave Step only: a sound sent whole loses it
          for (const i of [307, 326, 345, 364, 383]) if (X.get(d, i) === 2 && X.get(d, i - 10) !== 10) X.set(d, i, X.get(edit, i));
          assert.deepEqual(edited(edit, d, isDeluxe), [], `${p.key} ${p.group}, ${p.label} = ${x}`);
          n++;
        }
      }
      assert.ok(n > CHANGES / 4, `${n} changes`);
    } finally { await u.close(); }
  });

  test(`${model}: patches, names, favourites and scales read and written through the app's client`, opt, async () => {
    const u = await unit(model);
    try {
      const { api, send, t } = connect(u, def);
      const r = rng(5); const s = obj('sound');
      const kept = [];
      for (const [b, i] of [[0, 0], [0, 127], [3, 64], [7, 0], ...(isDeluxe ? [[8, 3], [17, 127]] : [])]) {
        const d = randomPatch(def, r);
        await send(def.tidySend(s.slots.store(b, i, api.ctx, d)));
        const got = await s.slots.fetch(api, b, i);
        assert.deepEqual(diff(got, d), [], X.slotName(b, i));
        assert.equal(X.word(got, 2), 128 * b + i, 'the unit writes the place into the patch');
        kept.push([b, i, d]);
      }
      for (const [b, i, d] of kept) assert.deepEqual(diff(await s.slots.fetch(api, b, i), d), []);
      const names = []; await s.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
      assert.equal(names.length, 128); assert.equal(names[0], s.name(kept[0][2])); assert.equal(names[127], s.name(kept[1][2]));

      // select loads it into the edit buffer
      await send(s.slots.recall(3, 64));
      assert.deepEqual(edited(await u.edit(), kept[2][2], isDeluxe), []);

      const f = obj('favourites'); const fav = f.init(); (isDeluxe ? [5, 2303, 0, 2943] : [5, 1023, 0, 700]).forEach((n, k) => X.setWord(fav, 2 * k, n));
      await send(f.sendAll.build(fav));
      assert.deepEqual(Array.from((await f.fetch(api)).slice(0, fav.length)), Array.from(fav));

      const sc = obj('scale');
      for (const n of [0, 31]) {
        sc.target.set(n);
        const d = sc.init(); for (let k = 0; k < 128; k++) X.writeScale(d, k, Math.floor(r() * 20000) - 10000);
        sc.setName(d, `Scale ${n}`); await send(sc.sendAll.build(d));
        const got = await sc.fetch(api);
        assert.deepEqual(Array.from(got), Array.from(d), `user scale ${n + 1}`);
      }
      sc.target.set(0);

      // a sound cut short by another one: the unit starts over
      const [a, b] = [randomPatch(def, r), randomPatch(def, r)];
      await send(X.M.load(a).slice(0, 9)); await send(X.M.load(b));
      assert.deepEqual(edited(await u.edit(), b, isDeluxe), []);

      // the unit acknowledges every piece of a write, the last one too: what a sent dump waits for
      const at = X.M.write(1, 1, a);
      for (const m of at) { const { out } = await u.send(m); assert.ok(out.some((x) => def.awaitOnSend(m).answer(x)), 'answered'); }
      assert.ok(t.log.every((m) => X.parse(m)?.cmd !== 8), 'no rename');
    } finally { await u.close(); }
  });

  test(`${model}: patches of older versions are converted as the OS does`, opt, async () => {
    const u = await unit(model);
    try {
      const r = rng(9); // words 881 and 882 are the mark: the unit leaves it out, the page adds it
      for (const version of [0x40, 0x95, 0x96, 0x98, 0x99, 0xa0, 0xa1, 0xaa, 0xab, 220, 1000, 0x3a98, 0x3a99, 0x3b5f, 0x3b60, 0x3e93, 0x3e94, 0x3e99, 0x3e9a, 0x3eac, 0x3ead]) {
        // the Explorer is younger than 1.5.0: its OS lacks that step
        if (model === 'Explorer' && (version < 0x96 || (version >= 1000 && version < 0x3a99))) continue;
        for (const magic of [true, false]) {
          const d = randomPatch(def, r); X.setWord(d, 0, version); if (!magic) d.fill(0, 0x6e2, 0x6e6);
          await u.send(X.M.write(0, 5, d));
          assert.deepEqual(diff(await u.slot(5), X.patchFrom(d, isDeluxe ? 16 : 8), [1, 881, 882]), [], `version ${version}${magic ? '' : ', without the later part'}`);
        }
      }
    } finally { await u.close(); }
  });

  if (isDeluxe) test('Deluxe: Multis read, stored with their sounds and opened', opt, async () => {
    const u = await unit(model);
    try {
      const { api, send, t } = connect(u, def);
      const r = rng(4); const s = obj('sound'); const m = obj('multi');
      const kept = [];
      for (const [b, i] of [[0, 0], [2, 77], [4, 127]]) {
        const d = m.init();
        for (const p of MULTI_PARAMS) { const o = p.options?.map((x) => x[0]); const { min, max } = paramRange(p); writeParam(d, p, o ? o[Math.floor(r() * o.length)] : min + Math.floor(r() * (max - min + 1))); }
        m.setName(d, `Multi ${b}-${i}`);
        const [up, lo] = [randomPatch(def, r), randomPatch(def, r)];
        await send(def.tidySend([...s.slots.store(8 + b, i, api.ctx, up), ...s.slots.store(13 + b, i, api.ctx, lo), ...m.slots.store(b, i, api.ctx, d)]));
        X.setWord(d, 0, 128 * b + i);
        kept.push([b, i, d, up, lo]);
      }
      for (const [b, i, d, up, lo] of kept) {
        assert.deepEqual(Array.from(await m.slots.fetch(api, b, i)), Array.from(d), `Multi ${b}-${i}`);
        assert.deepEqual(diff(await s.slots.fetch(api, 8 + b, i), up), []); assert.deepEqual(diff(await s.slots.fetch(api, 13 + b, i), lo), []);
        const { flash } = await u.call({ op: 'flash', n: 128 * b + i }); // what is there after switching off
        assert.deepEqual([bytes(flash[0]), bytes(flash[1]), bytes(flash[2])].map((x) => x.length), [128, X.PATCH, X.PATCH]);
        assert.equal(flash[0], hex(d)); assert.deepEqual(diff(bytes(flash[1]), up), []); assert.deepEqual(diff(bytes(flash[2]), lo), []);
      }
      const names = []; await m.slots.scanBank(api, 2, (i, n) => { names[i] = n; });
      assert.equal(names[77], 'Multi 2-77');
      await u.call({ op: 'programs' });
      await send(m.slots.recall(2, 77, api.ctx));
      const now = await u.call({ op: 'multi' });
      assert.equal(now.mode !== 0, true, 'in Multi mode'); assert.equal(now.hex, hex(kept[1][2]));
      assert.ok(t.log.every((x) => !(X.parse(x)?.cmd === 8)));
    } finally { await u.close(); }
  });

  test(`${model}: the texts of every value`, { skip: opt.skip || !isDeluxe }, async () => {
    const u = await unit(model);
    try {
      const { texts } = await u.call({ op: 'multitexts', of: MULTI_PARAMS.map((p) => [p.offset, p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i)]) });
      const same = (x) => x.replace(/^([A-G])(\d)#$/, '$1#$2').replace(/^OFF$/, 'Off').replace(/^ON$/, 'On'); // the OS writes C1#
      MULTI_PARAMS.forEach((p, k) => { if (!texts[k]) return; const mine = p.options ? p.options.map((o) => o[1]) : texts[k].map((_, i) => String((p.format ?? String)(p.min + i))); assert.deepEqual(texts[k].map(same), mine, p.label); });
      assert.ok(texts.filter(Boolean).length >= 26);
    } finally { await u.close(); }
  });
} });
