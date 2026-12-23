// Third part of clavia-nordlead4-emu.test.js: the maker's own factory sounds, loaded from Nord Sound Manager files by the editor
// and, as they are, by the unit's OS 1.32: both must get the same. Skipped without the factory file, the unpacked firmware or
// the emulator (they stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/clavia-nordlead4.js';
import { D } from '../js/devices/defs/clavia-nordlead4-data.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { theUnit, same, ctx, rawMessage, bitsOf, FACTORY } from './helpers/clavia-nordlead4-unit.mjs';

const have = fs.existsSync(FACTORY), { ok, send, edit, settled } = theUnit(), [O] = def.objects, F = def._test.files;

test('factory files: 297 programs and 90 performances in their places, through message, translator and importer', { skip: !have }, async () => {
  const all = await F.readAll('restore.nl4b', new Uint8Array(fs.readFileSync(FACTORY)));
  assert.equal(all.filter((x) => x.object === 'program').length, 297); assert.equal(all.length, 387); assert.equal(new Set(all.map((x) => x.label)).size, 387, 'every place once');
  for (const x of all) {
    const o = def.objects.find((y) => y.key === x.object); assert.ok(x.name); same(o.fromSyx(x.msgs), x.data, x.label);
    assert.deepEqual(o.fromCommon(o.toCommon(x.data), o.init()).data, x.object === 'program' ? D.clean(x.data) : x.data);
    if (x.object !== 'program') continue;
    const c = o.toCommon(x.data); delete c.extra; const r = o.fromCommon(c, o.init());
    for (const k of ['freq', 'resonance', 'filterEnv', 'track', 'fAttack', 'fDecay', 'fSustain', 'fRelease', 'aAttack', 'aDecay', 'aSustain', 'aRelease', 'glide', 'mode', 'unison', 'bend', 'level', 'octave', 'fxOn', 'fxAmount', 'spaceMix', 'aVelocity', 'mix', 'wave1', 'wave2', 'semi']) {
      const v = (d, key = k) => d[O.params.find((p) => p.key === key).field], d = x.data;
      if (k === 'fxAmount' && !v(d, 'fxOn')) continue; if (k === 'spaceMix' && (!v(d, 'spaceOn') || !v(d))) continue;
      const mix = v(d, 'mix'); if ((mix === 0 && /^(wave2|semi)$/.test(k)) || (mix === 127 && /^(wave1|wave2|semi|octave|mix)$/.test(k)) || (k === 'semi' && v(d, 'wave2') === 5)) continue; // a silent oscillator is not carried over
      if (k === 'wave1' && v(d) === 5 && v(d, 'wavetable') > 96) continue;
      assert.ok(Math.abs(v(r.data) - v(d)) <= 1, `${x.name} ${k}: ${v(d)} -> ${v(r.data)}`);
    }
  }
});

test('factory programs become what the unit makes of them', { skip: !have || !ok }, async () => {
  const zip = await readZip(new BytesSource(new Uint8Array(fs.readFileSync(FACTORY)), 'restore')), all = [];
  for (const e of zip.entries) { const b = await zip.read(e), one = F.readOne(e.name, b); if (one) all.push({ ...one, bits: bitsOf(b.subarray(26, -2)), v: b[25], file: e.name }); }
  const programs = all.filter((x) => x.object === 'program' && (x.v === 7 || x.bank === 0)).filter((_, i) => i % 6 === 0), seen = new Set();
  for (const x of programs) {
    await send(rawMessage(D.encodeStored(3, 7, x.data), x.v, x.bits), 20);
    const want = D.clean(x.data).subarray(0, D.BODY); await send(O.slots.recall(3, 7, ctx()), 60);
    same(want, await settled(want, async () => D.clean(await edit(0)).subarray(0, D.BODY)), `${x.file}, format ${x.v}`); seen.add(x.v);
  }
  assert.ok(programs.length >= 35, String(programs.length)); assert.ok(seen.has(7));
});
