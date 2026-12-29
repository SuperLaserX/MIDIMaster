// The files of the USB memory both ways through the unit's own routines, and the settings that go only with a file. Skipped as
// kawai-es920-write-a-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers/kawai-es920.js';
import * as P from '../js/devices/defs/kawai-es920-params.js';
import * as F from '../js/devices/defs/kawai-es920-data.js';

const u8 = (l) => Uint8Array.from(l), any = (seed) => { const r = H.dice(seed), d = F.init(); for (const p of P.PARAMS) { const v = H.valuesOf(p, d); H.put(p, d, v[r(v.length)]); } return d; };
test('es920: registrations and startup setting as files, both ways', { skip: H.skip }, async () => {
  const u = await H.unit(), file = async (kind, n) => u8((await u.ask('store', { kind, n })).bytes);
  try {
    const three = await file(3), own = F.readFile(three); assert.equal(own.list.length, 28); assert.deepEqual(F.writeFile(3, own.list), three); for (const i of [0, 1, 4, 27]) { const six = await file(6, i + 1); assert.deepEqual(F.readFile(six).list, [own.list[i]], `place ${i}`); assert.deepEqual(F.writeFile(6, [own.list[i]], i + 1), six); }
    const list = Array.from({ length: 28 }, (_, i) => any(i + 1)); assert.equal((await u.ask('load', { kind: 3, bytes: [...F.writeFile(3, list)] })).result, 0); assert.deepEqual(F.readFile(await file(3)).list, list);
    const one = any(99); assert.equal((await u.ask('load', { kind: 6, n: 6, bytes: [...F.writeFile(6, [one], 6)] })).result, 0); assert.deepEqual(F.readFile(await file(3)).list, list.map((d, i) => (i === 5 ? one : d)));
    const start = F.readFile(await file(1)); assert.equal(start.kind, 1); assert.equal(start.list[0].length, F.SIZE); assert.ok(start.list[0][2] < 38);
    const bad = F.writeFile(6, [one]); bad[2] = 0x4e; assert.notEqual((await u.ask('load', { kind: 6, n: 1, bytes: [...bad] })).result, 0);
  } finally { u.close(); }
});
test('es920: a registration from a file plays with all its settings, and the rhythm pages show them', { skip: H.skip }, async () => {
  const u = await H.unit(), { rhythm, registration } = H.BUTTON;
  try {
    for (let n = 0; n < 6; n++) {
      await u.ask('fresh'); const d = any(n + 40); if (n < 4) H.put(H.by('style'), d, (n * 31 + 9) % F.STYLES.length); H.put(H.by('acc'), d, n % 3); await u.ask('load', { kind: 6, n: 1, bytes: [...F.writeFile(6, [d])] }); await u.push(registration);
      assert.deepEqual(H.differ(d, await u.state(), P.PARAMS.filter((p) => p.key !== 'parts')), [], `file ${n}`); assert.equal((await u.state())[0x64], d[0x64]); await u.ask('keep');
      const text = await u.push(rhythm), style = F.STYLES[d[0x63] >> 1]; assert.ok(text.includes(style.slice(0, 10)), `${text} ${style}`); assert.match(text, new RegExp(`${['All', 'B\\+Dr', 'Drum'][d[0x64]]}\\|`)); assert.match(text, new RegExp(`= *${H.own(H.by('styleTempo'), d)}$`));
      await u.ask('back'); await u.push(H.BUTTON.exit); const seen = Object.fromEntries((await H.pages(u, await H.menu(u, 4))).map(([t, v]) => [t.trim(), v.replace(/^= ?/, '').trim()])), is = (t, key) => assert.equal(String(seen[t]).toLowerCase(), H.shown(H.by(key), d).toLowerCase(), `${t} ${n} ${JSON.stringify(seen)}`);
      is('4-1 Rhythm Vol.', 'rhythmVolume'); is('4-2 Auto Fill-In', 'fillIn'); is('4-3 O.F. Ad-lib', 'adLib'); is('4-4 ACC Mode', 'acc'); if (n % 3 === 0) is('4-4 Bass Inv.', 'bassInversion'); if (n % 3 === 2) assert.equal(seen['4-4 Preset Chord'], H.shown(H.by('presetChord'), d).replace(' ', ''));
    }
  } finally { u.close(); }
});
