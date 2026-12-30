// The table of what each editor accepts (devices/deviceindex.js): it agrees with the definitions, "Loads into" of the Head
// Library says the same from it as from the definitions, and an import loads the editors of its messages only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { deviceIndex, setDeviceIndex, traitsOfRow, modelKey, makerKey, rowOf } = await import('../js/devices/deviceindex.js');
const { DEF_IDS, loadDef, getDevice } = await import('../js/devices/registry.js');
const { loadMode, modeFor, patchFromObject } = await import('../js/devices/patches.js');
const { fitFor, fitObject } = await import('../js/devices/generic/sendto.js');
const { targetsFor } = await import('../js/core/ui/mainlib.js');
const { defsForMessages, importSysex } = await import('../js/core/mainlib/importers.js');
const TOOL = fileURLToPath(new URL('../tools/device_index.mjs', import.meta.url));
const flat = (x, out = []) => { if (typeof x === 'number') out.push(x); else for (const y of x) flat(y, out); return out; };

test('the table agrees with every definition (else: node tools/device_index.mjs)', { timeout: 900000, skip: !existsSync(TOOL) }, () => {
  const r = spawnSync(process.execPath, [TOOL, '--check'], { encoding: 'utf8', maxBuffer: 1 << 26 }); // (part by part, each in its own process)
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(0, 3000));
});

test('"Loads into" from the table is what the definitions say', async () => {
  const table = await deviceIndex(), ids = ['roland-jp8080', 'roland-jp8000', 'korg-m1', 'korg-m1r', 'yamaha-dx7', 'yamaha-tx802', 'access-virus-ti2', 'novation-supernova2', 'roland-jv1080', 'ensoniq-esq1', 'roland-system8'].filter((id) => DEF_IDS.includes(id));
  const defs = []; for (const id of ids) defs.push([id, await loadDef(id)]);
  let n = 0;
  for (const [from, def] of defs) for (const obj of def.objects.filter((o) => o.toCommon && o.init)) {
    const patch = patchFromObject(getDevice(from), def, obj, obj.init());
    if (!patch) continue;
    const out = await targetsFor(patch);
    assert.ok(out.length <= DEF_IDS.length);
    for (const [id, d] of defs) {
      let want = null;
      for (const o of [...d.objects.filter((x) => x.key === patch.kind), ...d.objects]) { const mode = loadMode(getDevice(id), d, o, patch); if (mode) { want = { object: o.key, mode }; break; } }
      const got = out.find((t) => t.id === id);
      assert.deepEqual(got ? { object: got.object, mode: got.mode } : null, want, `${from} ${obj.key} into ${id}`);
      n++;
      for (const [i, o] of d.objects.entries()) assert.equal(modeFor(getDevice(id), d, traitsOfRow(table[id].o[i], table[id].o), patch), loadMode(getDevice(id), d, o, patch));
    }
  }
  assert.ok(n > 60, String(n));
});

test('a sound saved in an editor goes back to the page it came from, in every editor', async () => {
  const table = await deviceIndex(), wrong = []; let n = 0;
  for (const id of DEF_IDS) {
    const row = table[id]; if (!row) continue;
    const objects = row.o.map(([key, label, kinds]) => ({ key, label, ...(kinds ? { patchKinds: kinds } : {}) })), files = (row.f ?? []).map(([kind, label]) => ({ kind, label, actions: [{ headLibrary: true }] }));
    const g = { entry: { id }, def: { objects, files } };
    for (const [i, o] of objects.entries()) {
      if (files.some((f) => f.kind === o.key)) continue; // a file of the unit has its own way in
      const patch = { kind: o.key, device: { id }, native: { bytes: 'AA==' } }, r = { kind: o.key, device: id, native: true };
      const fit = fitFor(g, r), page = fitObject(g, r, o);
      if (fit?.obj !== o || fit.mode !== 'native' || page?.mode !== 'native' || modeFor({ id }, {}, traitsOfRow(row.o[i], row.o), patch) !== 'native') wrong.push(`${id} ${o.key}`);
      n++;
    }
  }
  assert.deepEqual(wrong, []); assert.ok(n > 1500, String(n));
  // "Loads into" says it too; the OB-12's program is not its timbre
  for (const [id, key] of [['boss-gt5', 'patch'], ['roland-td30', 'kit'], ['oberheim-ob12', 'program']]) assert.equal((await targetsFor({ kind: key, device: { id }, native: { bytes: 'AA==' } })).find((t) => t.id === id)?.object, key, id);
  const ob = { entry: { id: 'oberheim-ob12' }, def: { objects: table['oberheim-ob12'].o.map(([key, label, kinds]) => ({ key, label, patchKinds: kinds || undefined })) } };
  assert.equal(fitObject(ob, { kind: 'program', device: 'oberheim-ob12', native: true }, ob.def.objects.find((o) => o.key === 'timbre')), null);
});

test('an editor without a row is loaded instead', async () => {
  const full = await deviceIndex(), def = await loadDef('roland-jp8080'), obj = def.objects.find((o) => o.key === 'patch'), patch = patchFromObject(getDevice('roland-jp8080'), def, obj, obj.init());
  const want = await targetsFor(patch), { 'roland-jp8000': gone, ...less } = full;
  assert.ok(gone);
  try { setDeviceIndex(less); assert.deepEqual(await targetsFor(patch), want); } finally { setDeviceIndex(full); }
  assert.deepEqual(rowOf(def).o, full['roland-jp8080'].o);
});

test('an import asks the editors of its messages only, and all those of the maker when a message is not known', async () => {
  assert.equal(modelKey(Uint8Array.from([0xf0, 0x41, 0x10, 0, 0x64, 0x12, 1, 0xf7])), '41:0064');
  assert.equal(modelKey(Uint8Array.from([0xf0, 0x41, 0x10, 0x6a, 0x12, 1, 0xf7])), '41:6a');
  assert.equal(makerKey(Uint8Array.from([0xf0, 0, 0x20, 0x33, 1, 0xf7])), '00 20 33');
  assert.equal(modelKey([0xf0, 0x42, 0x31, 0x58, 0x40, 0xf7]), '42:3:58');
  assert.equal(modelKey([0xf0, 0x42, 0x30, 0, 1, 0x4b, 0x40, 0xf7]), '42:3:00014b');
  assert.equal(modelKey([0xf0, 0x43, 0, 9, 0x20, 0, 0xf7]), '43:0:09');
  const def = await loadDef('roland-jp8080'), obj = def.objects.find((o) => o.key === 'patch');
  const bytes = flat(obj.toSyx(obj.init(), { deviceId: 0x10, channel: 0, entry: getDevice('roland-jp8080'), data: {}, names: {}, loaded: new Set(), settings: {} })), msgs = [];
  for (let i = 0, a = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { msgs.push(Uint8Array.from(bytes.slice(a, i + 1))); a = i + 1; }
  const few = await defsForMessages(msgs), table = await deviceIndex(), wide = DEF_IDS.filter((id) => table[id]?.s?.includes('41'));
  assert.ok(few.some((d) => d.id === 'roland-jp8080') && few.some((d) => d.id === 'roland-jp8000'), few.map((d) => d.id).join());
  assert.ok(few.length < 12 && wide.length > 100, `${few.length} of ${wide.length}`);
  assert.equal(new Set(few.map((d) => d.def)).size, few.length, 'a definition of several units once');
  const { patches } = await importSysex(msgs, { file: 'a.syx' });
  assert.ok(patches.some((p) => p.device.id === 'roland-jp8080' && p.kind === 'patch'));
  const always = DEF_IDS.filter((id) => !table[id] || table[id].a); // no row yet, or their messages have no fixed first bytes
  assert.ok(always.length < 6, `always loaded: ${always}`);
  assert.deepEqual((await defsForMessages([Uint8Array.from([0xf0, 0x6f, 1, 2, 0xf7])], { wide: true })).map((d) => d.id), always);
  assert.deepEqual((await defsForMessages([], { also: ['korg-m1r'] })).map((d) => d.id).filter((id) => !always.includes(id)), ['korg-m1r']);
});
