// Korg wavestate (js/devices/defs/korg-wavestate*.js, korg-cp-*.js): the definition, the Performance and Program
// objects, the files, MIDI, and the USB link's reads through the real bridge (server/link) to a fake wavestate. The
// sounds of the firmware (re/korg/wavestate/fw, never in tracked files) are read and written back where they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import def, { _test as T } from '../js/devices/defs/korg-wavestate.js';
import * as W from '../js/devices/defs/korg-wavestate-perf.js';
import { M, LAYERS, VOICE, MODULATORS } from '../js/devices/defs/korg-wavestate-model.js';
import * as F from '../js/devices/defs/korg-wavestate-files.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import { MIDI } from '../js/devices/defs/korg-wavestate-midi.js';
import { Emitter } from '../js/core/emitter.js';
import { createKorgLink } from '../js/core/link/korg-link.js';
import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge } from '../server/link/korg.mjs';
import { WAVESTATE } from '../server/link/korg-wavestate.mjs';
import { FakeUnit } from './helpers/fake-korg.mjs';
import { installFakeDom, settle } from './helpers/fakedom.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const obj = (key) => def.objects.find((o) => o.key === key);
const PERF = obj('perf');
const PROG = obj('prog');
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
const bytesOf = (d) => M.unpack(d).msg;

// ------------------------------------------------------------------ the definition
test('wavestate: the definition: four layers, their pages, not live, no writes over the link', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['setup', 'perf', 'prog', 'global']);
  assert.deepEqual(LAYERS, ['A', 'B', 'C', 'D']);
  assert.equal(PERF.sections.length, 3 + 4 * 5);
  assert.equal(PROG.sections.length, 5);
  assert.ok(PERF.notLive && PROG.notLive);
  assert.equal(PERF.multi.count, 4);
  assert.deepEqual(def.deviceIds, ['korg-wavestate']);
  assert.match(def.coverage, /Not on hardware/);
  assert.equal(typeof PERF.toCommon, 'function');
  assert.equal(typeof PROG.fromCommon, 'function');
  // no action sends a sound; the bridge has no writes for it
  for (const o of [PERF, PROG]) assert.ok(!o.actions.some((a) => a.sends), o.key);
  assert.equal(WAVESTATE.writes, undefined);
  const accepted = def.files.flatMap((k) => k.accept.split(','));
  for (const ext of F.FILE_EXTS) assert.ok(accepted.includes(ext), ext);
  // only the wavestate's words
  const words = JSON.stringify([def.coverage, def.unitSetup, def.files.map((f) => f.label), ...def.objects.map((o) => [o.note, o.generator?.note, o.params.map((p) => p.help), Object.values(o.groupInfo || {}).map((x) => x.note)])]);
  assert.ok(!/modwave|\bmw(perf|prog)/i.test(words), words.match(/.{40}(modwave|mwp).{40}/i)?.[0]);
});

test('wavestate: the starting sounds, the name box, a file written and read back', () => {
  for (const [o, ext] of [[PERF, '.wsperf'], [PROG, '.wsprog']]) {
    const d = o.init();
    assert.equal(M.kindOf(d), o.key);
    o.nameField.set(d, 'Glass Ladder 2');
    assert.equal(o.nameField.get(d), 'Glass Ladder 2');
    const file = F.singleFile(W.itemOf(d));
    assert.equal(F.readFile(file).ext.product, 'wavestate');
    const back = def.readFile(`x${ext}`, file);
    assert.equal(back.length, 1);
    assert.equal(back[0].name, 'Glass Ladder 2');
    assert.equal(back[0].object, o.key);
    assert.ok(same(bytesOf(back[0].data), bytesOf(d)));
    assert.equal(def.files.find((k) => k.kind === 'wssound').identify(file, `x${ext}`).name, 'x');
  }
  const bundle = F.bundleFile([W.itemOf(PERF.init()), W.itemOf(PROG.init())]);
  assert.match(def.files.find((k) => k.kind === 'wsbundle').identify(bundle, 'b.wsbundle').notes, /1 performance, 1 program/);
  assert.equal(T.filePatches(bundle).length, 2);
});

test('wavestate: every parameter: get then set changes nothing, set then get gives the value', () => {
  for (const o of [PROG, PERF]) {
    const d = o.init();
    const orig = d.slice();
    let n = 0;
    const bad = [];
    for (const p of o.params) {
      const leaf = p.meta?.leaf;
      const v = view(p, d);
      const was = p.get(d);
      p.set(d, was);
      if (!same(d, orig)) { bad.push(`${p.key}: get then set`); d.set(orig); }
      if (v.hidden || v.readOnly || leaf?.kind === 'sel' || leaf?.kind === 'fx') continue;
      let other = was === v.max ? v.min : v.max;
      if (v.options) { const x = v.options.find((q) => q[0] !== was); if (!x) continue; other = x[0]; }
      p.set(d, other);
      n++;
      if (p.get(d) !== other) bad.push(`${p.key}: set ${other}, got ${p.get(d)}`);
      p.set(d, was);
      if (p.get(d) !== was) bad.push(`${p.key}: set back ${was}, got ${p.get(d)}`);
      if (!same(d, orig)) d.set(orig);
    }
    assert.deepEqual(bad.slice(0, 10), [], o.key);
    assert.ok(n > (o === PERF ? 1500 : 400), `${o.key}: ${n} values tried`);
  }
});

test('wavestate: a layer\'s program is this voice; the wave sequence\'s steps are a grid', () => {
  const d = PROG.init();
  assert.ok(PROG.params.some((p) => p.meta?.leaf?.key?.startsWith(`patch.0.data<${VOICE}>.osc.`)));
  const type = PROG.params.find((p) => /velocity_zone\.0#/.test(p.meta?.leaf?.key || '') && view(p, d).options?.some((o) => /Wave Seq/.test(o[1])));
  type.set(d, view(type, d).options.find((o) => /Wave Seq/.test(o[1]))[0]);
  const counts = PROG.params.filter((p) => p.meta?.leaf?.kind === 'count' && /velocity_zone\.0\.wave_sequencer/.test(p.meta.leaf.key));
  assert.equal(counts.length, 7, 'a timing lane and six value lanes');
  for (const c of counts) c.set(d, 4);
  assert.ok(PROG.stepParams(d).length >= 7 * 4, `${PROG.stepParams(d).length} step values`);
  const perf = PERF.init();
  const channel = (i) => PERF.params.find((p) => p.key === `ch${LAYERS[i]}.channel`);
  channel(3).set(perf, 5);
  assert.equal(channel(3).get(perf), 5);
  assert.equal(channel(0).get(perf), -2, 'the other layers stay on the Global Channel');
  assert.deepEqual(LAYERS.map((L) => view(PERF.params.find((p) => p.key === `ch${L}.program`), perf).options[0][1]), Array(4).fill('Init Program'));
  channel(3).set(perf, -2);
  assert.equal(channel(3).get(perf), -2);
});

// the wavestate's ten modulators stand in another order than the modwave's: each source list offers its own
test('wavestate: the source lists of the EG, LFO and key track routes offer the wavestate\'s modulators', () => {
  const d = PROG.init();
  const names = new Set(MODULATORS.map((m) => m[0]));
  const offered = (rx) => {
    const p = PROG.params.find((x) => rx.test(x.meta?.leaf?.key || '') && !view(x, d).hidden);
    return view(p, d).options.map((o) => o[1]).filter((t) => names.has(t));
  };
  assert.deepEqual(offered(/frequency_eg_modulation\.modulation\.source\.type$/), ['Filter ADSR', 'Pitch ADSR']);
  assert.deepEqual(offered(/frequency_lfo_modulation\.modulation\.source\.type$/).sort(), ['Amp LFO', 'Filter LFO', 'Pan LFO', 'Pitch LFO']);
  assert.deepEqual(offered(/level_lfo_modulation\.modulation\.source\.type$/).sort(), ['Amp LFO', 'Filter LFO', 'Pan LFO', 'Pitch LFO']);
});

// ------------------------------------------------------------------ MIDI
test('wavestate: identity, the layers\' Mod Knobs on their own CCs, program change', () => {
  const setup = obj('setup');
  const labels = { 0x05: 'wavestate', 0x1d: 'wavestate mkII', 0x14: 'wavestate module', 0x0d: 'wavestate SE' };
  for (const [code, label] of Object.entries(labels)) {
    assert.match(def.describeIdentity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x5b, 1, Number(code), 0, 3, 2, 1, 0, 0xf7]), new RegExp(`^${label} \\(OS 3\\.2\\.1\\)`));
  }
  assert.deepEqual([...def.identity.family], [0x5b, 1]);
  const d = setup.init();
  const ccs = setup.params.filter((p) => /^Layer [A-D] Mod Knobs$/.test(p.group)).map((p) => {
    const m = [].concat(p.send(127, { channel: 0, deviceId: 0 }, d)).flat(Infinity);
    return m[1];
  });
  assert.deepEqual(ccs, [80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, ...Array.from({ length: 16 }, (_, i) => 102 + i)]);
  // no message of the editor is the factory test page's SysEx
  const sim = def.simulate();
  assert.equal(def.describeIdentity(sim.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]), 'wavestate (OS 3.2.1)');
  const src = fs.readFileSync(path.join(ROOT, 'js/devices/defs/korg-cp-midi.js'), 'utf8');
  assert.ok(!/0xf0, 0x42, 0x22/i.test(src));
  assert.equal(MIDI.DEFAULT_CC.modKnobs.length, 8);
});

// ------------------------------------------------------------------ translation
test('wavestate: a program through the common form and back keeps its filter and amp envelope', () => {
  const a = PROG.init();
  const cut = PROG.params.find((p) => p.group === 'Filter' && p.label === 'Frequency' && !view(p, a).hidden);
  const v = view(cut, a);
  cut.set(a, Math.round((v.min + v.max) / 2));
  const out = PROG.fromCommon(PROG.toCommon(a));
  const b = out.data ?? out;
  assert.equal(M.kindOf(b), 'prog');
  const freq = (d) => PROG.toCommon(d).filter.cutoff;
  assert.ok(freq(a) > 0 && freq(a) < 1);
  assert.ok(Math.abs(freq(b) - freq(a)) < 0.02, `${freq(a)} -> ${freq(b)}`);
});

// ------------------------------------------------------------------ the firmware's own sounds
const INTERNAL = path.join(ROOT, 're/korg/wavestate/fw/root/Korg/FileSystem/Internal/AutoImport');
const corpus = [];
(function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(performance|program)$/.test(e.name)) corpus.push(p);
  }
}(INTERNAL));
test('wavestate: the sounds in the firmware come back byte for byte, and every value set to itself', { skip: !corpus.length && 'the firmware (re/) is not here' }, () => {
  let exact = 0;
  for (const f of corpus) {
    const b = new Uint8Array(fs.readFileSync(f));
    const [s] = W.soundsOf(b);
    assert.ok(same(W.itemOf(s.data), b), path.basename(f));
    const o = obj(s.object);
    const before = bytesOf(s.data).slice();
    for (const p of [...o.params, ...o.stepParams(s.data)]) if (!view(p, s.data).hidden) p.set(s.data, p.get(s.data));
    if (same(bytesOf(s.data), before)) exact++;
  }
  assert.equal(corpus.length, 93);
  assert.ok(exact >= 90, `${exact} of 93 unchanged (the others have control characters in a lane's name)`);
});

// ------------------------------------------------------------------ the USB link, reads only
const ORIGIN = 'http://localhost:8020';
const A = '169.254.9.201';
const infoOf = (name) => PB.encode(PB.create('ObjectInfo', { name, uuid: new Uint8Array(16).fill(7) }));
const PERF_MSG = Buffer.from(M.unpack(M.initPerformance()).msg);
const PROG_MSG = Buffer.from(M.unpack(M.initProgram()).msg);

async function linkSetup() {
  const unit = new FakeUnit({ product: 'wavestate' });
  unit.on('SoundLibraryService.ExportToBuffer', (q) => ({ buffer: (q.row_id || []).map(Number).map((row) => {
    const r = unit.db.get(row);
    const data = r.type === 5 ? PERF_MSG : r.type === 4 ? PROG_MSG : Buffer.from([0x0a, 1, 0x61]);
    return Buffer.from(F.writeItem({ type: r.payload, data, info: infoOf(r.info.name) }));
  }) }));
  unit.on('ObjectService.WriteToBuffer', (q) => {
    const o = unit.find(q.object_path);
    return o ? { buffer: o.path === '|Current Performance|Object' ? PERF_MSG : Buffer.from([8, 1]) } : { result: 'RESULT_NO_OBJECT' };
  });
  await unit.start();
  const korgBridge = createKorgBridge({
    dial: ({ host, port }) => {
      const to = host === A ? { 50000: unit.callPort, 50001: unit.eventPort }[port] : 0;
      if (to) return net.connect({ host: '127.0.0.1', port: to });
      const dead = new net.Socket();
      process.nextTick(() => dead.destroy(new Error('unreachable')));
      return dead;
    },
    interfaces: () => [{ name: 'USB network', address: '169.254.5.142' }], profiles: [WAVESTATE],
    mdns: async (list) => [{ name: 'Korg wavestate 1', host: 'Korgwavestate1.local', address: A, via: list[0]?.address }],
    resolver: async () => [], timing: { connectMs: 400, mdnsMs: 5 },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korgBridge] });
  const fetchFn = async (url, { signal, ...init } = {}) => (await bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('none', { status: 404 });
  const rec = { puts: [], errors: [], nav: [] };
  const g = Object.assign(new Emitter(), {
    def, entry: { id: 'korg-wavestate', maker: 'Korg', model: 'wavestate' }, objectData: {}, rec, setBusy() {}, error: (e) => rec.errors.push(e), nav: (p) => rec.nav.push(p),
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    client: { hold: null }, host: { shell: {}, library: { put: async (e) => { rec.puts.push(e); return rec.puts.length; }, list: async () => [] } },
  });
  const link = T.LINK.linkOf(g, { korg: createKorgLink({ fetch: fetchFn }) });
  return { unit, g, link, rec, stop: async () => { link.close(); bridge.close(); await unit.stop(); } };
}

test('wavestate link: list, a sound into its page, the edit buffer, the backup: only reads reach the unit', async () => {
  installFakeDom();
  const t = await linkSetup();
  try {
    await t.link.check();
    assert.equal(t.link.state, 'open', t.link.why);
    assert.equal(t.link.unit.checked, false, 'no unit was checked');
    const perfs = await t.link.soundList(5);
    assert.ok(perfs.length >= 3);
    const s = await T.LINK.readSound(t.g, perfs[0].rowId);
    assert.equal(s.kind, 'perf');
    assert.ok(same(M.unpack(s.data).msg, PERF_MSG));
    await T.LINK.getEditBuffer(t.g);
    assert.ok(same(M.unpack(t.g.objectData.perf).msg, PERF_MSG));
    assert.deepEqual(t.rec.nav, ['perf']);
    const b = await t.link.run((reads, session) => T.LINK.readBackup(reads, session));
    const f = F.readFile(b.bytes);
    assert.equal(f.kind, 'Backup');
    assert.deepEqual(f.sections.map((x) => x.type), F.BACKUP_SECTIONS);
    assert.equal(F.itemsOf(b.bytes).length, b.count);
    assert.ok(b.count >= F.SOUND_TYPES.length * 3);
    assert.ok(def.readFile('x.wsbackup', b.bytes).length >= 6);
    // a write session is refused by the bridge, and nothing that writes was ever sent
    await assert.rejects(t.link.korg.open(A, { writes: true }), (e) => e.reason === 'no-writes');
    for (const c of t.unit.log) assert.ok(!/Set|Import|ReadFromBuffer|CopyFromDatabase|Delete|Update|Reboot|Randomize|Quit|Rename|StartSystem/.test(`${c.method}`), `${c.service}.${c.method}`);
  } finally { await t.stop(); }
});

test('wavestate link: the page draws, finds the unit and lists its library; Get opens a sound', async () => {
  installFakeDom();
  const t = await linkSetup();
  const root = document.createElement('div');
  const page = T.LINK.linkPage(root, t.g);
  try {
    const end = Date.now() + 8000;
    const gets = () => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Get' && !e.disabled);
    while (!gets().length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(t.rec.errors, []);
    assert.ok(gets().length >= 3, root.textContent.slice(0, 300));
    gets()[0].click();
    while (!t.g.objectData.perf && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    await settle?.();
    assert.equal(M.kindOf(t.g.objectData.perf), 'perf');
  } finally { page.destroy(); await t.stop(); }
});
