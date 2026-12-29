// User units of the logue instruments in complete dumps and in the Head Library (core/mainlib/logue-units.js, defs/korg-logue-dump.js,
// korg-logue-library.js, korg-logue-page.js, korg-drumlogue-page.js): what is the same unit, one copy of each, which slot is offered which
// unit, and the pages. All units here are made up (demoUnit, makeUnit2); the libraries are in memory.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText, answer, change, openDialog } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { importFiles, importSysex, IMPORTABLE } from '../js/core/mainlib/importers.js';
import { LOGUE_KIND, PLACES, keptUnit, readUnitFile, registerUnits, unitFile, unitKey, takesUnit, unitPatch, unitsFor, wholeUnit } from '../js/core/mainlib/logue-units.js';
import { findDuplicates } from '../js/core/mainlib/dedup.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { getDevice, loadDef } from '../js/devices/registry.js';
import { fitFor } from '../js/devices/generic/sendto.js';
import { targetsFor } from '../js/core/ui/mainlib.js';
import { noDumpText } from '../js/devices/generic/fulldump.js';
import { startCompleteDump, startCapture, addToHeadLibrary } from '../js/devices/generic/dumpjob.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { demoUnit, logueUnits } from '../js/devices/defs/korg-logue-units.js';
import { PLATFORMS, makeUnit2 } from '../js/devices/defs/korg-logue-units2.js';
import nts1 from '../js/devices/defs/korg-nts1.js';
import * as N1 from '../js/devices/defs/korg-nts1-units.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore());
const library = async (folder = null) => { const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => folder ?? new MemoryFolder() }).load(); if (folder) await lib.chooseFolder(); return lib; };
const units = async (lib) => (await lib.allRows()).filter((r) => r.kind === LOGUE_KIND);
const OSC = [['Fold', 0, 100, 0], ['Spread', -50, 50, 1], ['Table', 0, 7, 2]];
/** A file as Korg's tools write it: the manifest and the payload, no unit.bin. */
function korgFile(u, platform, { params, name = 'My Unit' } = {}) {
  const v = (o) => `${u[o + 2]}.${u[o + 1]}-${u[o]}`, size = u[0x3fc] | u[0x3fd] << 8, t = (o) => String.fromCharCode(...u.subarray(o, o + 13)).replace(/\0.*$/s, ''), s8 = (x) => (x << 24) >> 24, n = u[32];
  const header = { platform, module: { 1: 'modfx', 2: 'delfx', 3: 'revfx', 4: 'osc' }[u[0]], api: v(2), dev_id: 0, prg_id: 0, version: v(14), name: t(18), num_param: n, params: params ?? Array.from({ length: n }, (_, i) => { const o = 36 + 16 * i; return [t(o + 3), s8(u[o]), s8(u[o + 1]), u[o + 2] === 2 ? '' : '%']; }) };
  return zipBytes([{ name: `${name}/manifest.json`, bytes: new TextEncoder().encode(JSON.stringify({ header }, null, 4)) }, { name: `${name}/payload.bin`, bytes: u.slice(0x400, 0x400 + size) }]);
}
/** A device module as the pages and the dump job use it, on a simulated unit. */
async function device(id, lib = null, { handle = null, demo = false } = {}) {
  const def = await loadDef(id), entry = getDevice(id), sim = def.simulate({ channel: 0 }), g = new Emitter(), transport = new Emitter(), sent = [], saved = [], settings = {}, errors = [];
  const reply = handle ?? ((b) => sim.handle(b));
  Object.assign(g, {
    entry, def, demo, channel: 0, connected: true, job: null, destroyed: false, transport, ctx: { channel: 0, settings, names: {} }, setBusy() {}, error: (e) => errors.push(e), errors,
    client: {
      s: { minGap: 0 }, send: async (b) => { sent.push(Uint8Array.from(b)); const l = (await reply(Uint8Array.from(b))) ?? []; setTimeout(() => { for (const r of l) transport.emit('sysex', Uint8Array.from(r)); }, 0); },
      request: async (q, o) => { sent.push(Uint8Array.from(q)); for (const r of (await reply(Uint8Array.from(q))) ?? []) if (o.match(null, r)) return { raw: r }; throw new Error('no answer'); },
    },
    host: { device: { value: settings, update: (x) => Object.assign(settings, x) }, shell: { mainLibrary: async () => lib }, library: { put: async (e) => { saved.push(e); return saved.length; } } },
  });
  return { g, def, sim, sent, saved, errors };
}

// ---------------------------------------------------------------- what is the same unit
test('the same unit has one key, as a file and read back; another version, name, setting or code has another', async () => {
  const u = demoUnit(4, 'Waves', OSC, 64, 3), key = unitKey('nutekt-digital', u), file = korgFile(u, 'nutekt-digital');
  const p = await readUnitFile('My Unit.ntkdigunit', file); assert.equal(p.unit.key, key, 'the file and the unit in the instrument');
  assert.equal(unitKey('nutekt-digital', u.slice(0, -132)), key, 'without the zeros after the code'); assert.equal((await readUnitFile('x.ntkdigunit', N1.fileOf(u).bytes)).unit.key, key, 'a file that this editor saved');
  const dirt = Uint8Array.from(u); dirt[18 + 7] = 0x55; dirt[5] = 9; dirt[0x300] = 1; assert.equal(unitKey('nutekt-digital', dirt), key, 'bytes that say nothing: behind the end of a name, in the unused part of the head');
  for (const [o, what] of [[14, 'version'], [18, 'name'], [37, 'the range of a setting'], [39, 'the name of a setting'], [6, 'maker'], [10, 'number'], [0x400 + 50, 'code'], [1, 'platform']]) { const x = Uint8Array.from(u); x[o] ^= 2; assert.notEqual(unitKey('nutekt-digital', x), key, what); }
  // an effect: Korg's file names settings that the instrument does not keep
  const fx = demoUnit(2, 'Echo', [], 64, 3); assert.equal((await readUnitFile('e.ntkdigunit', korgFile(fx, 'nutekt-digital', { params: [['Time', 0, 100, '%']] }))).unit.key, unitKey('nutekt-digital', fx));
  const b = makeUnit2(PLATFORMS.nts1mkii, 4, 'Two', [['Shape', 0, 100, 1]]), k2 = unitKey('nts1mkii', b), padded = new Uint8Array(b.length + 9); padded.set(b); assert.equal(unitKey('nts1mkii', padded), k2);
  assert.notEqual(unitKey('nts1mkii', makeUnit2(PLATFORMS.nts1mkii, 4, 'Two', [['Shape', 0, 100, 1]], { version: [1, 0, 1] })), k2);
});
test('what is kept of a unit, and its bytes', async () => {
  const u = demoUnit(4, 'Waves', OSC, 64, 3), f = korgFile(u, 'nutekt-digital'), p = await readUnitFile('dir/My Unit.ntkdigunit', f);
  assert.deepEqual([p.kind, p.device.id, p.name, p.unit.kind, p.unit.platforms, p.unit.version, p.unit.api, p.unit.size, p.common], [LOGUE_KIND, 'korg-nts-1', 'Waves', 'osc', ['nutekt-digital'], '1.0-0', '1.1-0', 64, undefined]);
  assert.deepEqual(p.settings.Settings, { Fold: '0% to 100%', Spread: '-50% to +50%', Table: '1 to 8' }); assert.deepEqual(p.unit.params.map((x) => [x.name, x.min, x.max]), [['Fold', 0, 100], ['Spread', -50, 50], ['Table', 0, 7]]); assert.equal(p.source.file, 'dir/My Unit.ntkdigunit');
  assert.deepEqual(await unitFile(JSON.parse(JSON.stringify(p))), { name: 'My Unit.ntkdigunit', bytes: f }, 'the file, byte for byte');
  const r = await unitPatch('nutekt-digital', u, { source: { file: 'NTS-1', slot: 'Oscillator 1' } }); assert.deepEqual(keptUnit(r), { form: 'unit', bytes: u }); assert.deepEqual(await N1.unitOf((await unitFile(r)).bytes), u);
  for (const [k, P] of Object.entries(PLATFORMS)) { const b = makeUnit2(P, P.modules[0], 'Made', [['One', 0, 100, 1]]), x = await readUnitFile(`a${P.file}`, b); assert.deepEqual([x.unit.platforms, x.device.id, (await unitFile(x)).bytes], [[k], PLACES[k].device, b]); }
});
test('a file that no instrument would take is refused with the reason', async () => {
  const u = demoUnit(4, 'Waves', OSC, 64, 3), bad = Uint8Array.from(u); bad[0x400] = 0x58;
  await assert.rejects(readUnitFile('a.ntkdigunit', new Uint8Array(90)), /Not a user unit file/); await assert.rejects(readUnitFile('a.ntkdigunit', korgFile(bad, 'nutekt-digital')), /Its code is not that/); await assert.rejects(readUnitFile('a.ntkdigunit', korgFile(u, 'something')), /does not know/);
  await assert.rejects(readUnitFile('a.nts3unit', makeUnit2(PLATFORMS.nts3, 7, 'X').slice(0, 500)), /damaged/);
});

// ---------------------------------------------------------------- one copy, whichever way
test('one copy of each unit in the whole library: file, ZIP, folder, dump, JSON, another sub-library', async () => {
  const folder = new MemoryFolder(), lib = await library(folder), sim = nts1.simulate({ channel: 0 }), u = Uint8Array.from(sim.state.units.get('4.0')), file = korgFile(u, 'nutekt-digital');
  assert.ok(['a.prlgunit', 'a.mnlgxdunit', 'a.ntkdigunit', 'a.nts1mkiiunit', 'a.nts3unit', 'a.drmlgunit'].every((n) => IMPORTABLE.test(n)));
  const zip = zipBytes([{ name: 'pack/one.ntkdigunit', bytes: file }, { name: 'pack/again.ntkdigunit', bytes: N1.fileOf(u).bytes }]), get = (name, bytes) => importFiles([{ name, blob: new Blob([bytes]) }]);
  const a = await lib.createSub('A'), b = await lib.createSub('B');
  const one = await get('one.ntkdigunit', file); assert.deepEqual(one.patches.map((p) => p.kind), [LOGUE_KIND]); assert.equal(await lib.addPatches(a, one.patches), 1);
  const packed = await get('pack.zip', zip); assert.equal(packed.patches.length, 2); assert.equal(await lib.addPatches(b, packed.patches), 0); assert.equal((await get('one.zip', file)).patches[0].unit.key, one.patches[0].unit.key, 'the unit itself under the ending .zip');
  const dump = def => def.fullDump.flatMap((s) => sim.handle(Uint8Array.from(s.bytes({ channel: 0 })))), read = await importSysex(dump(nts1), { file: 'dump', device: 'korg-nts-1' });
  assert.equal(read.patches.length, sim.state.units.size, 'empty slots are nothing'); assert.ok(read.patches.every((p) => p.kind === LOGUE_KIND)); assert.equal(await lib.addPatches(b, read.patches), sim.state.units.size - 1);
  const rows = await units(lib); assert.equal(rows.length, sim.state.units.size); assert.equal(new Set(rows.map((r) => r.unit.key)).size, rows.length);
  assert.equal(await lib.addPatches(a, (await get('x.json', new TextEncoder().encode(JSON.stringify({ ...read.patches[1], id: 'another' })))).patches), 0);
  assert.equal((await lib.getPatch(a, one.patches[0].id)).native.form, 'file', 'the first one stays as it was');
  // another version is another unit; a change of the entry and a move keep it
  const v2 = Uint8Array.from(u); v2[14] = 5; await registerUnits(lib, [await unitPatch('nutekt-digital', v2)]); assert.equal((await units(lib)).length, rows.length + 1); assert.deepEqual((await units(lib)).filter((r) => r.name === 'Demo Waves').map((r) => r.unit.version).sort(), ['1.0-0', '1.0-5']);
  const p = await lib.getPatch(a, one.patches[0].id); p.notes = 'mine'; await lib.updatePatch(a, p); await lib.movePatch(a, b, p.id); assert.equal((await lib.getPatch(b, p.id)).notes, 'mine'); assert.equal((await units(lib)).length, rows.length + 1);
  assert.deepEqual(await findDuplicates(lib, { mode: 'settings' }), []);
  // the library read again from its folder is the same; what is there is plain rows and files, as before
  const again = await library(folder); assert.equal((await units(again)).length, rows.length + 1);
  // a unit whose file is gone does not keep a new one out
  await folder.remove([...folder.files.keys()].find((k) => k.endsWith(`${p.id}.json`))); const fresh = await library(folder); assert.equal(await fresh.addPatches(a, (await get('one.ntkdigunit', file)).patches), 1);
});
test('a unit that two instruments hold is one entry for both', async () => {
  const lib = await library(), u = demoUnit(4, 'Both', [], 64, 1); await registerUnits(lib, [await unitPatch('prologue', u)]); const r = await registerUnits(lib, [await unitPatch('nutekt-digital', u)]); assert.deepEqual([r.added, r.known], [0, 1]);
  const [row] = await units(lib); assert.deepEqual(row.unit.platforms, ['prologue', 'nutekt-digital']); assert.deepEqual((await lib.getPatch(row.sub, row.id)).unit.platforms, ['prologue', 'nutekt-digital']);
});
test('a library without user units, and rows as they were written before, stay the same', async () => {
  const folder = new MemoryFolder(), lib = await library(folder), entry = getDevice('korg-nts-1'), { patchFromObject } = await import('../js/devices/patches.js'), obj = nts1.objects[0], sub = await lib.createSub('Old');
  await lib.addPatches(sub, [patchFromObject(entry, nts1, obj, obj.init(), { name: 'A' }), patchFromObject(entry, nts1, obj, obj.init(), { name: 'A' })]); const rows = await lib.allRows(); assert.equal(rows.length, 2, 'sounds are not touched'); assert.ok(rows.every((r) => !('unit' in r)));
  assert.ok(!('unit' in await lib.getPatch(sub, rows[0].id)));
});

// ---------------------------------------------------------------- which slot is offered which unit
test('only units of the slot\'s kind and of this instrument; never as a sound', async () => {
  const lib = await library(), l = [], old = ['prologue', 'minilogue-xd', 'nutekt-digital'], takes = (at, from) => at === from || (['prologue', 'nutekt-digital'].includes(at) && old.includes(from));
  for (const [platform, x] of Object.entries(PLACES)) if (x.mark) for (const m of [1, 2, 3, 4]) l.push(await unitPatch(platform, demoUnit(m, `${platform.slice(0, 4)} ${m}`, [], 64, x.mark))); for (const [k, P] of Object.entries(PLATFORMS)) for (const m of P.modules) l.push(await unitPatch(k, makeUnit2(P, m, `${k} ${m}`)));
  await registerUnits(lib, l); const rows = await units(lib); assert.equal(rows.length, l.length);
  for (const platform of Object.keys(PLACES)) for (const kind of ['osc', 'mod', 'delay', 'reverb', 'synth', 'master', 'fx']) assert.deepEqual(unitsFor(rows, { kind, platform }).map((r) => r.id).sort(), l.filter((p) => p.unit.kind === kind && takes(platform, p.unit.platforms[0])).map((p) => p.id).sort(), `${platform} ${kind}`);
  // what the list offers is what the checks of the programs take (the minilogue xd: its own only, its program was not read)
  for (const id of ['korg-prologue', 'korg-minilogue-xd', 'korg-nts-1']) {
    const def = await loadDef(id), platform = Object.keys(PLACES).find((k) => PLACES[k].device === id), U = logueUnits({ name: 'X', product: 0, platform, mark: PLACES[platform].mark, file: PLACES[platform].file, message: () => [] }); assert.ok(def.fullDump.length);
    for (const p of l) { const ok = U.refused(await wholeUnit(p), p.unit.module) === null; if (id === 'korg-minilogue-xd') assert.ok(ok || !takesUnit(platform, p.unit)); else assert.equal(ok, takesUnit(platform, p.unit), `${p.name} on ${id}`); }
  }
  for (const id of ['korg-nts-1', 'korg-prologue', 'korg-nts-3', 'korg-drumlogue', 'roland-jp8080']) { const { g } = await device(id).catch(async () => ({ g: { def: await loadDef(id), entry: getDevice(id) } })); for (const r of rows) assert.equal(fitFor(g, r), null, `${r.name} is no sound for ${id}`); }
  for (const p of l) assert.deepEqual(await targetsFor(p), []);
});

// ---------------------------------------------------------------- complete dumps
const dumpOf = async (id, handle) => { const d = await device(id, null, { handle }), steps = d.def.fullDump.filter((s) => s.entry === 'User units' || /Global/.test(s.label)); await startCompleteDump(d.g, steps); return d; };
test('a complete dump holds every user unit, byte for byte; no other message than requests goes out', async () => {
  for (const [id, slots] of [['korg-nts-1', 48], ['korg-prologue', 48], ['korg-minilogue-xd', 48], ['korg-nts-1-mkii', 48], ['korg-nts-3', 50]]) {
    const d = await dumpOf(id), held = (d.sim.state?.units ?? d.sim.units); assert.deepEqual(d.errors, [], id); assert.equal(d.def.fullDump.filter((s) => s.entry === 'User units').length, slots, id);
    const e = d.saved.find((x) => id === 'korg-nts-1' ? true : x.name === 'User units'); assert.ok(e, id); assert.ok(d.sent.every((m) => ![0x4a, 0x1b, 0x1d, 0x1e].includes(m[6])), id);
    const { patches } = await importSysex(splitSysex(e.bytes), { file: 'd', device: id }); assert.ok(patches.length && patches.every((p) => p.kind === LOGUE_KIND), id); assert.ok(held?.size, id); { assert.equal(patches.length, held.size, id); assert.deepEqual(patches.map((p) => [...keptUnit(p).bytes].join()).sort(), [...held.values()].map((u) => [...u].join()).sort(), id); }
    // the dump goes back without its units
    for (const m of splitSysex(e.bytes)) assert.equal(typeof d.def.skipOnSend(m, { channel: 0 }), 'string', id);
    assert.ok(!(e.dump?.gaps?.length), `${id}: empty slots are not missing`);
  }
});
test('NTS-1: the dump ends when a slot does not answer or arrives cut, and names what is missing', async () => {
  const sim = nts1.simulate({ channel: 0 }), was = nts1.fullDump[0].timeout; assert.equal(was, 25000);
  const d = await device('korg-nts-1', null, { handle: (b) => (b[7] === 4 && b[8] === 0 ? sim.handle(b).map((r) => Uint8Array.from([...r.slice(0, -9), 0xf7])) : b[7] === 1 && b[8] === 0 ? [] : sim.handle(b)) });
  await startCompleteDump(d.g, nts1.fullDump.map((s) => ({ ...s, timeout: 30, quiet: 30, retry: 0 }))); assert.equal(d.saved.length, 1); assert.deepEqual(d.saved[0].dump.gaps.map((x) => x.label), ['Oscillator 1', 'Mod effect 1']);
});
test('a dump reads each unit twice; one that differs is read again, and left out with its name when it still differs', async () => {
  const sim = nts1.simulate({ channel: 0 }), count = {}, seen = [], is = (b, m, s) => b[6] === 0x1a && b[7] === m && b[8] === s, hit = (r, n) => r.map((x) => { const y = Uint8Array.from(x); y[200] ^= n; return y; });
  const d = await device('korg-nts-1', null, { handle: (b) => { const k = `${b[7]}.${b[8]}`, n = count[k] = (count[k] || 0) + 1, r = sim.handle(b); return is(b, 4, 0) && n === 1 ? hit(r, 1) : is(b, 4, 2) ? hit(r, n) : r; } });
  d.g.on('job', (j) => { if (j?.step) seen.push(j.step.label); }); await startCompleteDump(d.g, nts1.fullDump); assert.deepEqual([count['4.0'], count['4.2'], count['1.0'], count['4.1']], [3, 3, 2, 2]);
  // three bytes lost, as an NTS-1 did on USB: read again at once, without waiting for more
  const c = {}, cut = await device('korg-nts-1', null, { handle: (b) => { const k = `${b[7]}.${b[8]}`, r = sim.handle(b); return (c[k] = (c[k] || 0) + 1) === 1 && k === '4.0' ? r.map((x) => Uint8Array.from([...x.slice(0, 300), ...x.slice(303)])) : r; } }), t0 = performance.now(); await startCompleteDump(cut.g, nts1.fullDump); assert.ok(performance.now() - t0 < 8000); assert.equal(c['4.0'], 3); assert.deepEqual(cut.saved[0].dump.gaps, []);
  assert.ok(seen.includes('Oscillator 1') && seen.includes('Oscillator 1, second reading') && seen.includes('Oscillator 1, third reading')); assert.deepEqual(d.saved[0].dump.gaps.map((x) => [x.label, x.why]), [['Oscillator 3', 'its readings were not the same']]);
  const { patches } = await importSysex(splitSysex(d.saved[0].bytes), { file: 'd', device: 'korg-nts-1' }); assert.deepEqual(patches.map((p) => [...keptUnit(p).bytes].join()).sort(), [...sim.state.units].filter(([k]) => k !== '4.2').map(([, u]) => [...u].join()).sort());
  for (const [id, twice] of [['korg-prologue', true], ['korg-minilogue-xd', true], ['korg-nts-1-mkii', false], ['korg-nts-3', false]]) assert.ok((await loadDef(id)).fullDump.filter((s) => s.entry === 'User units').every((s) => !!s.twice === twice), id);
  // stopped between the two readings: the one is not kept
  const e = await device('korg-nts-1', null, { handle: (b) => { const r = sim.handle(b); if (is(b, 4, 1)) e.g.job.stop(true); return r; } }); await startCompleteDump(e.g, nts1.fullDump); assert.equal(splitSysex(e.saved[0].bytes).length, 1);
});
test('the saved dump goes into one sub-library for user units, once', async () => {
  const lib = await library(), d = await dumpOf('korg-nts-1'); d.g.host.shell.mainLibrary = async () => lib; const n = d.sim.state.units.size;
  assert.match(await addToHeadLibrary(d.g, [d.saved[0]].map((e) => ({ ...e, id: 1 }))), new RegExp(`${n} user units added, kept`)); assert.match(await addToHeadLibrary(d.g, d.saved), new RegExp(`no new user units \\(${n} there already\\)`)); assert.deepEqual(lib.subs().map((s) => [s.name, s.device.id]), [['NTS-1 user units', 'korg-nts-1']]); assert.equal((await units(lib)).length, n);
});
test('a device without a dump cannot hang: the button says why, a recording ends', async () => {
  assert.equal(noDumpText(nts1, 'NTS-1'), null); assert.match(noDumpText(await loadDef('korg-drumlogue'), 'drumlogue'), /does not send its data.*Drive/); assert.match(noDumpText({ noSysex: true }, 'X'), /The X sends no data over MIDI/); assert.equal(noDumpText({ panelDump: 'x', noSysex: true }), null); assert.equal(noDumpText({}), null); assert.equal(noDumpText(null), null);
  const { g, saved } = await device('korg-nts-1'); await startCapture(g, { name: 'Complete dump', patience: 40 }).finished; assert.equal(g.job, null); assert.equal(saved.length, 0);
  const b = await device('korg-nts-1'), job = startCapture(b.g, { name: 'Complete dump', patience: 60, quiet: 200 }); b.g.transport.emit('sysex', Uint8Array.of(0xf0, 1, 0xf7)); await new Promise((r) => setTimeout(r, 90)); assert.equal(b.g.job, job, 'data came: only the pause after it counts'); await job.finished; assert.equal(b.saved.length, 1);
});

// ---------------------------------------------------------------- the pages
const page = async (id, lib, o) => { const d = await device(id, lib, o), { unitsPage } = await import('../js/devices/defs/korg-logue-page.js'), U = id === 'korg-nts-1' ? N1.UNITS : (await loadDef(id))._logue?.UNITS ?? (await import('../js/devices/defs/korg-nts1mk2.js'))._test.UNITS, root = document.createElement('div'), v = unitsPage(root, d.g, U, 'do so.'); await settle(20); return { ...d, root, v, row: (kind, n) => root.findAll((e) => e.tagName === 'TABLE')[kind].findAll((e) => e.tagName === 'TR')[n] }; };
const click = async (row, label) => { byText(row, 'button', label).click(); await settle(20); };
/** The next file picker gives this file. */
function nextFile(name, bytes) { const make = document.createElement; document.createElement = (t) => { const e = make(t); if (t === 'input') { const press = e.click.bind(e); e.click = () => { if (e.getAttribute('type') !== 'file' && e.type !== 'file') return press(); document.createElement = make; e.files = [new File([bytes], name)]; return e.dispatchEvent({ type: 'change' }); }; } return e; }; }

test('Load opens the library first: the units that fit, else says so and offers a file, which the library then has too', async () => {
  const lib = await library(), d = await page('korg-nts-1', lib), had = Uint8Array.from(d.sim.state.units.get('4.0')), mine = demoUnit(4, 'Mine', OSC, 64, 3), file = korgFile(mine, 'nutekt-digital');
  await registerUnits(lib, [await unitPatch('nts1mkii', makeUnit2(PLATFORMS.nts1mkii, 4, 'Foreign')), await unitPatch('nutekt-digital', demoUnit(2, 'An Echo', [], 64, 3))]);
  await click(d.row(0, 1), 'Load...'); assert.match(openDialog().textContent, /no oscillator for the NTS-1.*1 oscillator for other instruments is not shown/s); nextFile('Mine.ntkdigunit', file); await answer('From a file...'); await settle(20);
  // the question names what goes and where it is kept; the old unit is in the library already
  assert.match(openDialog().textContent, /replaces Demo Waves in Oscillator 1 with Mine\. Demo Waves is kept in the Head Library/); assert.ok(!d.sent.some((m) => m[6] === 0x4a), 'nothing is written before the answer'); assert.deepEqual((await units(lib)).map((r) => r.name).sort(), ['An Echo', 'Demo Waves', 'Foreign']);
  await answer('Load'); await settle(40); assert.deepEqual(d.errors, []); assert.deepEqual(Uint8Array.from(d.sim.state.units.get('4.0')), mine); assert.equal((await units(lib)).filter((r) => r.name === 'Mine').length, 1);
  // back from the library: the list holds the two that fit, no other
  await click(d.row(0, 1), 'Load...'); const t = openDialog().textContent; assert.ok(/Demo Waves/.test(t) && /Mine/.test(t) && !/An Echo|Foreign/.test(t), t); await answer('Load'); await settle(20); await answer('Load'); await settle(40);
  assert.deepEqual(Uint8Array.from(d.sim.state.units.get('4.0')), had, 'byte for byte'); assert.equal((await units(lib)).length, 4, 'nothing twice'); assert.deepEqual(d.errors, []);
  // Cancel at the list and at the question: nothing is written
  const n = d.sent.filter((m) => m[6] === 0x4a).length; await click(d.row(0, 1), 'Load...'); await answer('Cancel'); await click(d.row(0, 1), 'Load...'); await answer('Load'); await settle(20); await answer('Cancel'); assert.equal(d.sent.filter((m) => m[6] === 0x4a).length, n); d.v.destroy();
});
test('a unit file for the prologue goes from the library into an NTS-1, after the same checks and the question', async () => {
  const lib = await library(), d = await page('korg-nts-1', lib), u = demoUnit(4, 'From Prologue', OSC, 64, 1); await registerUnits(lib, (await importFiles([{ name: 'a.prlgunit', blob: new Blob([korgFile(u, 'prologue')]) }])).patches);
  await click(d.row(0, 1), 'Load...'); assert.match(openDialog().textContent, /Made for.*From Prologue.*prologue/s); await answer('Load'); await settle(20); await answer('Load'); await settle(40); assert.deepEqual(d.errors, []); assert.deepEqual(Uint8Array.from(d.sim.state.units.get('4.0')), u); d.v.destroy();
});
test('a file follows the same rule as the library: the NTS-1 takes one for the prologue, the minilogue xd does not', async () => {
  const lib = await library(), u = demoUnit(4, 'From Prologue', OSC, 64, 1), file = korgFile(u, 'prologue'), d = await page('korg-nts-1', lib);
  await click(d.row(0, 1), 'Load...'); nextFile('a.prlgunit', file); await answer('From a file...'); await settle(20); assert.match(openDialog().textContent, /with From Prologue\..*From Prologue is made for the prologue\. The NTS-1 takes it too\. A faulty unit/s); assert.ok(!d.sent.some((m) => m[6] === 0x4a)); await answer('Load'); await settle(40);
  assert.deepEqual(d.errors, []); assert.deepEqual(Uint8Array.from(d.sim.state.units.get('4.0')), u); const row = (await units(lib)).find((r) => r.name === 'From Prologue'); assert.deepEqual([row.device, row.unit.platforms, row.unit.made], ['korg-prologue', ['prologue'], 'prologue'], 'registered as what it is'); assert.deepEqual((await unitFile(await lib.getPatch(row.sub, row.id))).bytes, file); d.v.destroy();
  const x = await page('korg-minilogue-xd', lib), n = x.sent.length; await click(x.row(0, 1), 'Load...'); nextFile('a.prlgunit', file); await answer('From a file...'); await settle(20); assert.match(x.errors[0].message, /for the prologue, not for the minilogue xd/); assert.equal(x.sent.length, n, 'nothing is sent'); x.v.destroy();
  // the bytes damaged: refused on both ways
  const bad = Uint8Array.from(u); bad[0x400] = 0x58; await click((await page('korg-nts-1', lib)).row(0, 1), 'Load...'); await answer('Cancel'); await assert.rejects(readUnitFile('a.prlgunit', korgFile(bad, 'prologue')), /Its code is not that/); assert.match(N1.UNITS.refused(await N1.unitOf(korgFile(bad, 'prologue')), 4), /Its code is not that/);
});
test('a unit made for the prologue that an NTS-1 held says so', async () => {
  const p = await unitPatch('nutekt-digital', demoUnit(4, 'Held', [], 64, 1)); assert.deepEqual([p.unit.platforms, p.unit.made, p.settings.Unit['Made for'], p.device.id], [['nutekt-digital'], 'prologue', 'prologue', 'korg-nts-1']);
  const old = JSON.parse(JSON.stringify(p.unit)); delete old.made; assert.equal(takesUnit('nutekt-digital', old), true, 'an entry without the field'); assert.equal(takesUnit('minilogue-xd', p.unit), false);
});
test('Save to library, one slot and all; a slot is written only by Load', async () => {
  const lib = await library(), d = await page('korg-nts-1', lib), n = d.sim.state.units.size; await click(d.row(0, 1), 'Save to library'); assert.equal((await units(lib)).length, 1); await click(d.row(0, 1), 'Save to library'); assert.equal((await units(lib)).length, 1);
  await click(d.root, 'Save all to library'); await settle(40); assert.equal((await units(lib)).length, n); assert.deepEqual(d.errors, []); assert.ok(d.sent.every((m) => [0x19, 0x1a].includes(m[6]))); d.v.destroy();
});
test('the old unit goes to a file when the library does not take it', async () => {
  const { keepOld } = await import('../js/devices/defs/korg-logue-library.js'), u = demoUnit(4, 'Old', [], 64, 3), lib = await library(); let files = 0; const save = () => { files++; };
  const g = (l, demo = false) => ({ demo, entry: getDevice('korg-nts-1'), host: { shell: { mainLibrary: async () => l } } });
  assert.equal(await keepOld(g(lib), 'nutekt-digital', u, 'Oscillator 1', save), 'library'); assert.equal(files, 0); assert.equal(await keepOld(g(null), 'nutekt-digital', u, 'x', save), 'file'); assert.equal(await keepOld(g(lib, true), 'nutekt-digital', u, 'x', save), 'file', 'demo units stay out of the library'); assert.equal(files, 2);
  const broken = await library(); broken.addPatches = async () => 0; assert.equal(await keepOld(g(broken), 'nutekt-digital', u, 'x', save), 'file', 'the library says yes but holds nothing'); assert.equal(files, 3);
});
test('NTS-1 mkII: Load from the library, Remove keeps the unit there', async () => {
  const lib = await library(), d = await page('korg-nts-1-mkii', lib), P = PLATFORMS.nts1mkii, u = makeUnit2(P, 4, 'Fresh', [['One', 0, 100, 1]]); await registerUnits(lib, [await unitPatch('nts1mkii', u), await unitPatch('nutekt-digital', demoUnit(4, 'Older', [], 64, 3))]);
  await click(d.row(0, 2), 'Load...'); assert.ok(!/Older/.test(openDialog().textContent)); await answer('Load'); await settle(20); await answer('Load'); await settle(40); assert.deepEqual(d.errors, []); assert.ok(d.row(0, 2).textContent.includes('Fresh'));
  await click(d.row(0, 1), 'Remove'); assert.match(openDialog().textContent, /is kept in the Head Library/); await answer('Remove'); await settle(40); assert.equal((await units(lib)).length, 3); assert.deepEqual(d.errors, []); d.v.destroy();
});
test('drumlogue: the Drive page loads from the library and saves to it', async () => {
  const F = await import('../js/devices/defs/korg-drumlogue-drive.js'), { drivePage, useDrive } = await import('../js/devices/defs/korg-drumlogue-page.js'), { demoFiles } = await import('../js/devices/defs/korg-drumlogue-demo.js'), lib = await library(), { g, errors } = await device('korg-drumlogue', lib), dr = F.memoryDrive(demoFiles()), before = await useDrive(g, dr);
  const total = Object.values(before.units).flat().filter((u) => !u.why).length, root = document.createElement('div'); drivePage(root, g); await settle(); await click(root, 'Save units to library'); await settle(20); assert.equal((await units(lib)).length, total); await registerUnits(lib, [await unitPatch('drumlogue', makeUnit2(PLATFORMS.drumlogue, 5, 'AA New'))]);
  await click(root, 'Replace...'); assert.match(openDialog().textContent, /AA New/); await answer('Load'); await settle(20); assert.match(openDialog().textContent, /is kept in the Head Library/); await answer('Replace'); await settle(30); assert.deepEqual(errors, []); assert.ok((await F.scan(dr)).units.synth.some((u) => u.name === 'AA New')); assert.equal((await units(lib)).length, total + 1);
});
test('Head Library page: a user unit is listed as what it is, without category, and saved as its file', async () => {
  const lib = await library(), { mainLibraryView } = await import('../js/shell/mainlibrary.js'), errors = [], root = document.createElement('div'); await registerUnits(lib, [await unitPatch('nutekt-digital', demoUnit(4, 'Waves', OSC, 64, 3))]);
  const v = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} }); await settle(); const tr = byText(root, 'tr', 'Waves'); assert.match(tr.textContent, /Oscillator.*Logue unit/s); tr.click(); await settle(30);
  const detail = root.findAll((e) => e.classList.contains('ml-detail'))[0], t = detail.textContent; assert.match(t, /Fold/); assert.ok(!/Category|Shared model/.test(t), t.slice(0, 300)); assert.ok(byText(detail, 'button', 'Unit file')); assert.ok(!byText(detail, 'button', '.syx')); assert.ok(detail.findAll((e) => e.tagName === 'A' && e.getAttribute('href') === '#/d/korg-nts-1/units').length); assert.deepEqual(errors, []); v.destroy();
});
