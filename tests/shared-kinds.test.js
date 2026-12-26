// A sound is a sound whatever an editor calls it (patch, program, preset, tone, single...), and a kit is a kit:
// js/core/mainlib/format.js sharedKind / rowKind, js/devices/patches.js loadMode, js/devices/generic/sendto.js fitFor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { loadDef, getDevice } from '../js/devices/registry.js';
import { patchFromObject, objectFromPatch, sharedKindOf } from '../js/devices/patches.js';
import { indexRow, rowKind } from '../js/core/mainlib/format.js';

globalThis.document ??= { createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, append() {}, setAttribute() {}, addEventListener() {} }), addEventListener() {}, querySelector: () => null };
const { fitFor } = await import('../js/devices/generic/sendto.js');

// the units every check uses; the rest is loaded part by part
const KITS = ['roland-jv2080', 'roland-jv1080', 'roland-jv1010']; // with rhythm kits, the first also with sounds
const defs = new Map();
for (const id of ['waldorf-blofeld', 'roland-jp8080', 'roland-alphajuno1', 'korg-ms2000', 'yamaha-tg33', 'yamaha-dx7', 'sequential-prophet-6', ...KITS]) defs.set(id, await loadDef(id));
const loaded = async (ids) => { const list = ids.filter((id) => getDevice(id)); for (const id of list) defs.set(id, await loadDef(id)); return list; };
const G = (id) => ({ entry: getDevice(id), def: defs.get(id) });
const holds = (id, as) => (defs.get(id).objects || []).find((o) => sharedKindOf(o) === as);
const patchOf = (id, as) => { const o = holds(id, as); return patchFromObject(getDevice(id), defs.get(id), o, o.init(), { name: 'Test' }); };

test('a sound of one maker loads into a sound of another, whatever each calls it', () => {
  const ids = ['waldorf-blofeld', 'roland-jp8080', 'roland-alphajuno1', 'korg-ms2000', 'yamaha-tg33'];
  const words = new Set(ids.map((id) => holds(id, 'sound')?.key));
  assert.ok(words.size > 1, 'the units use different words');
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const p = patchOf(a, 'sound'), fit = fitFor(G(b), indexRow(p));
    assert.equal(fit?.mode, 'translate', `${a} into ${b}`);
    assert.ok(objectFromPatch(G(b).entry, G(b).def, fit.obj, p)?.data, `${a} into ${b}: translated`);
  }
});

testByDefs(import.meta.url, 'every sound and kit object takes a foreign one without failing', async (t, ids) => {
  const list = await loaded(ids);
  const bad = [];
  for (const [as, from] of [['sound', ['waldorf-blofeld', 'roland-jp8080', 'yamaha-dx7']], ['rhythm', KITS]]) {
    const src = from.map((id) => patchOf(id, as));
    for (const id of list) for (const p of src) {
      const obj = holds(id, as);
      if (!obj || p.device.id === id) continue;
      try { if (!objectFromPatch(G(id).entry, G(id).def, obj, p)?.data) bad.push(`${id} ${obj.key} from ${p.device.id}: nothing`); } catch (e) { bad.push(`${id} ${obj.key} from ${p.device.id}: ${e.message}`); }
    }
  }
  assert.deepEqual(bad, []);
});

testByDefs(import.meta.url, 'every sound goes into other makers\' units without failing; oscillators and LFOs are lists', async (t, ids) => {
  const list = await loaded(ids);
  const bad = [];
  const into = ['roland-jp8080', 'waldorf-blofeld', 'korg-ms2000', 'yamaha-dx7', 'sequential-prophet-6'];
  for (const id of list) {
    if (!holds(id, 'sound')) continue;
    const p = patchOf(id, 'sound');
    for (const k of ['osc', 'lfo']) if (p.common[k] != null && !Array.isArray(p.common[k])) bad.push(`${id}: ${k} is not a list`);
    for (const to of into) if (to !== id) try { if (!objectFromPatch(G(to).entry, G(to).def, holds(to, 'sound'), p)?.data) bad.push(`${id} into ${to}: nothing`); } catch (e) { bad.push(`${id} into ${to}: ${e.message}`); }
  }
  assert.deepEqual(bad, []);
  const old = patchOf('sequential-prophet-6', 'sound');
  old.common.lfo = old.common.lfo[0]; // as stored before
  assert.ok(objectFromPatch(G('roland-jp8080').entry, G('roland-jp8080').def, holds('roland-jp8080', 'sound'), old).data);
});

test('sounds do not go into kits, and rows kept before `as` are judged by their kind', () => {
  const kit = KITS[0];
  assert.equal(sharedKindOf(fitFor(G(kit), { ...indexRow(patchOf('waldorf-blofeld', 'sound')), device: 'x' }).obj), 'sound');
  const old = { kind: 'sound', device: 'waldorf-blofeld', hasCommon: true, native: true };
  assert.equal(rowKind(old), 'sound');
  assert.equal(rowKind({ ...old, kind: 'performance' }), null);
  assert.equal(rowKind({ ...old, kind: 'sound', as: null }), null);
  assert.equal(rowKind({ ...old, hasCommon: false }), null);
  assert.equal(fitFor(G('roland-jp8080'), old)?.mode, 'translate');
  assert.equal(fitFor(G('roland-jp8080'), { ...old, kind: 'sequence' }), null);
});
