// Roland SPD-SX: its files, its drive (in memory), waves, kits to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test, demoDrive, demoFiles, simulate } from '../js/devices/defs/roland-spdsx.js';
import * as F from '../js/devices/defs/roland-spdsx-files.js';
import * as P from '../js/devices/defs/roland-spdsx-params.js';
import * as C from '../js/devices/defs/roland-spdsx-drive.js';
import * as D from '../js/devices/defs/roland-spdsx-data.js';
import { toCommon, fromCommon, findWave } from '../js/devices/defs/roland-spdsx-translate.js';
import { readParam, writeParam, writeShown } from '../js/core/model/memmap.js';
import { readAudio, wavBytes } from '../js/core/sample/file.js';

const KIT = new Map(_test.KIT_PARAMS.map((p) => [p.key, p])), SYS = new Map(_test.SYSTEM_PARAMS.map((p) => [p.key, p]));
const pad = (d, p, tag) => F.get(d, F.padAt(p) + F.indexOf(D.PAD, tag));
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const yes = async () => true;

test('kits and setups go to text and back', () => {
  for (const k of [0, 1, 2]) { const d = _test.demoKit(k), t = F.writeKit(d); assert.deepEqual(F.readKit(t), d); assert.equal(F.writeKit(F.readKit(t)), t); }
  const s = F.setChainName(F.makeSystem(), 7, 'Last one'); F.put(s, F.systemAt('KitChain', 'Stp19', 7), 99);
  assert.deepEqual(F.readSystem(F.writeSystem(s)), s); assert.equal(F.chainName(s, 7), 'Last one'); assert.equal(F.chainName(s, 0), 'KIT CHAIN');
});

test('damaged and strange files', () => {
  const t = F.writeKit(F.makeKit());
  assert.throws(() => F.readKit(t.slice(0, 4000)), /damaged/); assert.throws(() => F.readKit('<Other></Other>'), /not a kit/); assert.throws(() => F.readKit(''), /not a kit/);
  const d = F.readKit(t.replace('<Level>100<', '<Level>900<').replace('<Tempo>1200<', '<Tempo>7<').replace(/<Wv>-1</, '<Wv>-9<')); // the unit's own limits
  assert.equal(F.get(d, 0), 100); assert.equal(F.get(d, 1), 200); assert.equal(pad(d, 0, 'Wv'), -1);
});

test('every value of the files has a control or a name, but for the unused ones', () => {
  const missed = (list, params, d0) => {
    const seen = new Set();
    for (const t of upTo(21)) for (const sync of [0, 1]) for (const view of upTo(15)) {
      const d = Uint8Array.from(d0); if (d.length === F.KIT) { F.setFxType(d, F.FX.fx1, t); F.setFxType(d, F.FX.fx2, t); d[F.KIT - 1] = view; } else { F.setFxType(d, F.FX.master, t); d[F.SYSTEM - 1] = view % 8; }
      if (sync) for (let i = 0; i < d.length - 1; i += 2) if (!d[i] && !d[i + 1]) d[i + 1] = 1;
      for (const p of params) { if (p.dynamic?.(d, {})?.hidden) continue; const v = readParam(d, p), e = Uint8Array.from(d), to = p.options ? (p.dynamic?.(d, {})?.options ?? p.options).find(([x]) => x !== v)?.[0] : v === p.min ? p.max : p.min; if (to === undefined) continue; writeShown(e, p, to, {}); for (let i = 0; i < d.length - 1; i++) if (e[i] !== d[i]) { seen.add(i >> 1); break; } }
    }
    return list.flatMap((p) => p.rows.map((r, i) => [`${p.tag} ${r[0]}`, p.at + i])).filter(([, at]) => !seen.has(at)).map(([t]) => t);
  };
  const upTo = (n) => Array.from({ length: n }, (_, i) => i);
  P.setWaves(new Map([[0, { name: 'A', tag: 0 }], [5, { name: 'B', tag: 1 }]]));
  assert.deepEqual([...new Set(missed(F.KIT_PARTS, _test.KIT_PARAMS, F.makeKit()).map((t) => t.replace(/\d+$/, '')))], ['KitPrm Nm', 'KitPrm SubNm', 'KitPrm Fx1Prm', 'KitPrm Fx2Prm'], 'names have text boxes; no type uses the last effect values');
  assert.deepEqual([...new Set(missed(F.SYSTEM_PARTS, _test.SYSTEM_PARAMS, F.makeSystem()).map((t) => t.replace(/\d+$/, '')))], ['KitChain Nm', 'MEfctPrm FltrPrm', 'MEfctPrm DrPrm', 'MEfctPrm SpPrm', 'MEfctPrm FxPrm'], 'the same in the setup');
  P.setWaves(null);
});

test('effects: a new type starts with its own values, sync shows the right one', () => {
  const d = F.makeKit(), shown = () => _test.KIT_PARAMS.filter((p) => p.group === 'FX1' && !p.dynamic?.(d, {})?.hidden).map((p) => p.label);
  writeParam(d, KIT.get('fx1.type'), 5); assert.equal(F.get(d, F.FX.fx1.prm(1)), 30);
  assert.deepEqual(shown().slice(0, 6), ['On', 'Type', 'Rate', 'Rate sync', 'Depth', 'Manual'].filter((x) => shown().includes(x)));
  const rates = () => _test.KIT_PARAMS.filter((p) => p.group === 'FX1' && p.label === 'Rate' && !p.dynamic(d, {}).hidden);
  assert.equal(rates().length, 1); assert.ok(!rates()[0].options); F.put(d, F.FX.fx1.prm(0), 1); assert.equal(rates().length, 1); assert.ok(rates()[0].options, 'a note value');
  const s = F.makeSystem(); writeParam(s, SYS.get('dlypreset'), 2); assert.equal(F.get(s, F.systemAt('MEfctPrm', 'DrType')), 1); assert.equal(F.get(s, F.systemAt('MEfctPrm', 'DrPrm0')), 1);
});

test('the drive: kits, setup, waves in the unit\'s order', async () => {
  const dr = await demoDrive(), g = app(); C.setDrive(g, dr);
  assert.equal(dr.kits.length, 3); assert.equal(dr.waves.size, 12); assert.equal(dr.waves.get(dr.order[0]).name, 'Demo Bass'); assert.equal(dr.tags[1], 'Snare');
  await C.openKit(g, 1); const d = g.objectData.kit; assert.equal(F.kitName(d), 'Demo 2');
  F.setKitName(d, 'Mine'); assert.equal(await C.saveKit(g, d, { form: async () => ({ k: '7' }), confirm: yes }), 7); assert.equal(dr.kits.at(-1).name, 'Mine'); assert.equal(dr.before, null, 'nothing was there');
  assert.equal(await C.saveKit(g, d, { form: async () => ({ k: '0' }), confirm: async () => false }), null); assert.equal(dr.kits[0].name, 'Demo 1');
  await C.saveKit(g, d, { form: async () => ({ k: '0' }), confirm: yes }); assert.equal(dr.kits[0].name, 'Mine');
  assert.match(await C.putBack(g), /Kit 001/); assert.equal(dr.kits[0].name, 'Demo 1'); assert.equal(F.kitName(await C.openKit(g, 0)), 'Demo 1');
  const s = await C.openSystem(g); writeParam(s, SYS.get('midich'), 3); assert.equal(await C.saveSystem(g, s, { confirm: yes }), true); assert.equal(readParam(await C.openSystem(g), SYS.get('midich')), 3);
  C.setDrive(g, null);
});

test('waves: WAV files both ways, at free numbers, in the list', async () => {
  const dr = await demoDrive(), g = app(); C.setDrive(g, dr);
  const own = wavBytes({ channels: [Float32Array.from({ length: 500 }, (_, i) => Math.sin(i / 9) / 2)], rate: 44100, bits: 16 });
  const other = wavBytes({ channels: [0, 1].map(() => Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 20) / 2)), rate: 48000, bits: 24 });
  const r = await C.addWaves(g, [{ name: 'Cowbell with a long name.wav', bytes: own }, { name: 'Other.wav', bytes: other }, { name: 'bad.wav', bytes: new Uint8Array(100) }]);
  assert.deepEqual(r.added, [12, 13]); assert.equal(r.bad.length, 1); assert.deepEqual(await C.soundOf(g, 12), own, 'untouched where it fits');
  const a = readAudio(await C.soundOf(g, 13)); assert.deepEqual([a.rate, a.bits, a.channels.length], [44100, 16, 2]); assert.ok(Math.abs(a.frames - 4410) < 3);
  assert.equal(dr.waves.get(12).name, 'Cowbell with'); assert.equal(dr.waves.get(12).path, '00/0012.WAV'); assert.equal(dr.order[0], 12);
  await C.saveWave(g, 12, { name: 'Zap', tag: 3, tempo: 905 }); assert.equal(dr.order.at(-1), 12);
  const again = F.readWave(F.decode(await dr.read(F.waveFile(12)))); assert.deepEqual([again.name, again.tag, again.tempo], ['Zap', 3, 905]);
  assert.deepEqual(F.readList(F.decode(await dr.read(F.LIST_FILE))), dr.order);
  await C.putBack(g); assert.equal(dr.waves.get(12).name, 'Cowbell with'); assert.equal(dr.order[0], 12);
  C.setDrive(g, null);
});

test('kits and the shared model', async () => {
  const g = app(); C.setDrive(g, await demoDrive());
  const d = _test.demoKit(1), c = toCommon(d); assert.equal(c.notes.length, 11); assert.equal(c.notes.find((n) => n.note === 36).name, 'Demo Kick'); assert.deepEqual(fromCommon(c, F.makeKit()).data, d);
  const { data, report } = fromCommon({ kind: 'rhythm', name: 'Other unit', notes: [{ note: 36, name: 'Kick 9', level: 0.5, pan: -1 }, { note: 38, name: 'Demo Snare', level: 1 }, { note: 60, name: 'Zither' }] }, F.makeKit());
  assert.equal(F.kitName(data), 'Other un'); assert.deepEqual([pad(data, 7, 'NoteNum'), pad(data, 7, 'WvLevel'), pad(data, 7, 'WvPan')], [36, 50, 0]); assert.equal(pad(data, 4, 'Wv'), 2); assert.ok([0, 1].includes(pad(data, 7, 'Wv'))); assert.ok(report.mapped.length);
  assert.deepEqual(findWave('demo clap'), { n: 4, exact: true }); C.setDrive(g, null);
});

test('files, folders and the simulated unit', async () => {
  const f = def.files[0], b = F.encode(F.writeKit(_test.demoKit(0))); assert.equal(f.identify(b).name, 'Demo 1'); assert.equal(f.identify(F.encode('<WvPrm>\n</WvPrm>')), null); assert.equal(f.patches(b)[0].object, 'kit');
  const { memoryDir } = await import('../js/core/sample/folder.js'); await assert.rejects(C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) })), /No folder Roland/);
  const inner = Object.fromEntries(Object.entries(demoFiles()).map(([k, v]) => [k.slice('Roland/SPD-SX/'.length), v])); assert.equal((await C.openFolder(memoryDir('SPD-SX', inner))).kits.length, 3);
  const u = simulate(); assert.deepEqual(u.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0].slice(5, 8), [0x41, 0x5b, 2]); u.handle([0xc9, 42]); assert.equal(u.state.kit, 42);
});
