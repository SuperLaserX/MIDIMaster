// Korg multi/poly (js/devices/defs/korg-multipoly*.js, korg-cp-*.js): the definition, the Performance and Program
// objects, the files, MIDI, and the USB link's reads through the real bridge (server/link) to a fake multi/poly. The
// objects are compared with those of its own program, and the parts of sounds in its firmware are read, where they are
// (re/korg/multipoly, never in tracked files).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import def, { _test as T } from '../js/devices/defs/korg-multipoly.js';
import * as W from '../js/devices/defs/korg-multipoly-perf.js';
import { M, LAYERS, VOICE, MODULATORS } from '../js/devices/defs/korg-multipoly-model.js';
import * as F from '../js/devices/defs/korg-multipoly-files.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import { MIDI } from '../js/devices/defs/korg-multipoly-midi.js';
import { DX } from '../js/devices/defs/korg-modwave-desc.js';
import { MP_DESC } from '../js/devices/defs/korg-multipoly-params.js';
import { toStored } from '../js/devices/defs/korg-modwave-values.js';
import { Emitter } from '../js/core/emitter.js';
import { createKorgLink } from '../js/core/link/korg-link.js';
import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge } from '../server/link/korg.mjs';
import { MULTIPOLY } from '../server/link/korg-multipoly.mjs';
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
test('multi/poly: the definition: four layers, their pages, not live, no writes over the link', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['setup', 'perf', 'prog', 'global']);
  assert.deepEqual(LAYERS, ['A', 'B', 'C', 'D']);
  assert.equal(PERF.sections.length, 3 + 4 * 6);
  assert.equal(PROG.sections.length, 6);
  assert.ok(PERF.notLive && PROG.notLive);
  assert.equal(PERF.multi.count, 4);
  assert.deepEqual(def.deviceIds, ['korg-multipoly']);
  assert.match(def.coverage, /Not on hardware/);
  assert.equal(typeof PERF.toCommon, 'function');
  assert.equal(typeof PROG.fromCommon, 'function');
  // no action sends a sound, no wavetable goes to the unit; the bridge has no writes for it
  for (const o of [PERF, PROG]) assert.ok(!o.actions.some((a) => a.sends), o.key);
  assert.equal(def.wavetables.send, null);
  assert.equal(MULTIPOLY.writes, undefined);
  const accepted = def.files.flatMap((k) => k.accept.split(','));
  for (const ext of F.FILE_EXTS) assert.ok(accepted.includes(ext), ext);
  // only the multi/poly's words
  const words = JSON.stringify([def.coverage, def.unitSetup, def.files.map((f) => f.label), def.wavetables, def.wavetables.files.map((f) => f.label),
    ...def.objects.map((o) => [o.note, o.generator?.note, o.params.map((p) => p.help), Object.values(o.groupInfo || {}), (o.actions || []).map((a) => [a.label, a.title])])]);
  assert.ok(!/modwave|wavestate|\bmw(perf|prog)/i.test(words), words.match(/.{40}(modwave|wavestate|mwp).{40}/i)?.[0]);
});

test('multi/poly: the starting sounds, the name box, a file written and read back', () => {
  for (const [o, ext] of [[PERF, '.mpperf'], [PROG, '.mpprog']]) {
    const d = o.init();
    assert.equal(M.kindOf(d), o.key);
    o.nameField.set(d, 'Glass Ladder 2');
    assert.equal(o.nameField.get(d), 'Glass Ladder 2');
    const file = F.singleFile(W.itemOf(d));
    assert.equal(F.readFile(file).ext.product, 'multipoly');
    const back = def.readFile(`x${ext}`, file);
    assert.equal(back.length, 1);
    assert.equal(back[0].name, 'Glass Ladder 2');
    assert.equal(back[0].object, o.key);
    assert.ok(same(bytesOf(back[0].data), bytesOf(d)));
    assert.equal(def.files.find((k) => k.kind === 'mpsound').identify(file, `x${ext}`).name, 'x');
  }
  const bundle = F.bundleFile([W.itemOf(PERF.init()), W.itemOf(PROG.init())]);
  assert.match(def.files.find((k) => k.kind === 'mpbundle').identify(bundle, 'b.mpbundle').notes, /1 performance, 1 program/);
  assert.equal(T.filePatches(bundle).length, 2);
});

test('multi/poly: every parameter: get then set changes nothing, set then get gives the value', () => {
  for (const o of [PROG, PERF]) {
    const d = o.init();
    const orig = d.slice();
    let n = 0;
    const bad = [];
    // the Performance has 33,164, four times the same layer: one in five of them
    for (const p of o === PERF ? o.params.filter((_, i) => i % 5 === 0) : o.params) {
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
    assert.ok(n > (o === PERF ? 500 : 400), `${o.key}: ${n} values tried`);
  }
});

test('multi/poly: a program is its voice: four oscillators, two filters, 15 modulators, the settings of the type chosen', () => {
  const d = PROG.init();
  const p = (group, label) => PROG.params.find((x) => x.group === group && x.label === label && !view(x, d).hidden);
  for (const g of ['Osc 1', 'Osc 2', 'Osc 3', 'Osc 4', 'Noise', 'Ring Mod', 'Sync', 'X-Mod', 'Osc Common', 'Filter A', 'Filter B', 'Filter A Osc Mod', 'Filter B Osc Mod', 'Drive', 'Voice Variation']) {
    assert.ok(PROG.params.some((x) => x.group === g && !view(x, d).hidden), g);
  }
  assert.equal(MODULATORS.length, 15);
  const v = PB.decode(M.model(d).root.patch[0].data, VOICE);
  assert.deepEqual(v.common.voice_modulator.map((m) => m.name), MODULATORS.map((m) => m[0]));
  // Osc Type: Classic shows Waveform, Digital the wavetable, Waveshaper the shape
  const type = p('Osc 1', 'Osc Type');
  const seen = (rx) => PROG.params.filter((x) => x.group === 'Osc 1' && rx.test(x.meta?.leaf?.key || '') && !view(x, d).hidden).length;
  const counts = () => [seen(/va_osc/), seen(/digital_osc/), seen(/wave_shaper/)];
  assert.deepEqual(counts(), [5, 0, 0]);
  type.set(d, 1);
  assert.deepEqual(counts(), [0, 6, 0]);
  type.set(d, 2);
  assert.deepEqual(counts(), [0, 0, 7]);
  assert.equal(type.get(d), 2);
  // each envelope, LFO and key track route offers the modulators of its kind, this unit's own
  const offered = (rx) => { const x = PROG.params.find((q) => rx.test(q.meta?.leaf?.key || '')); return view(x, d).options.map((o) => o[1]).filter((t) => MODULATORS.some((m) => m[0] === t)); };
  assert.deepEqual(offered(/filter\.filter\.1\.mpoly_low_pass_filter\.common\.frequency_eg_modulation\.modulation\.source\.type$/), ['Filter A Envelope', 'Filter B Envelope', 'Pitch Envelope']);
  assert.deepEqual(offered(/amp\.level_lfo_modulation\.modulation\.source\.type$/), ['Filter A LFO', 'Filter B LFO', 'Amp LFO', 'Pitch LFO', 'PW/Morph LFO']);
  assert.deepEqual(offered(/pitch\.tune_lfo_modulation\.modulation\.source\.type$/).length, 5);
  assert.deepEqual(offered(/amp_eg\.trigger\.source\.type$/).length, 15, 'all modulators where any source goes');
});

test('multi/poly: its own two effects in their slots', () => {
  const d = PROG.init();
  for (const [slot, name, group, n] of [[0, 'Vintage Distortion', 'Pre FX', 7], [1, 'CX-3 Rotary Speaker', 'Mod FX', 43]]) {
    const type = PROG.params.find((p) => p.meta?.leaf?.key === `effect_rack.effect.${slot}#type`);
    const opt = view(type, d).options.find((o) => o[1] === name);
    assert.ok(opt, `${name} is offered`);
    type.set(d, opt[0]);
    assert.equal(type.get(d), opt[0]);
    const shown = PROG.params.filter((p) => p.group === group && p.meta?.leaf?.kind === 'val' && !view(p, d).hidden);
    assert.equal(shown.length, n, `${name}: ${shown.length} settings`);
    const back = PROG.init();
    back.set(d);
    for (const p of shown) { const u = view(p, d).max ?? 0; if (!view(p, d).options) { p.set(back, u); assert.equal(p.get(back), u, p.label); } }
  }
  const other = PROG.params.find((p) => p.meta?.leaf?.key === 'effect_rack.effect.2#type');
  assert.ok(!view(other, d).options.some((o) => /Rotary|Vintage Distortion/.test(o[1])));
});

test('multi/poly: a layer\'s MIDI channel; the Reverb Bus is the track after the layers', () => {
  const perf = PERF.init();
  const channel = (i) => PERF.params.find((p) => p.key === `ch${LAYERS[i]}.channel`);
  channel(3).set(perf, 5);
  assert.equal(channel(3).get(perf), 5);
  assert.equal(channel(0).get(perf), -2, 'the other layers stay on the Global Channel');
  assert.deepEqual(LAYERS.map((L) => view(PERF.params.find((p) => p.key === `ch${L}.program`), perf).options[0][1]), Array(4).fill('Init Program'));
  channel(3).set(perf, -2);
  assert.equal(channel(3).get(perf), -2);
  const root = M.model(perf).root;
  assert.equal(root.track.length, 5);
  assert.ok(root.track[4].aux_track);
  for (const t of root.track.slice(0, 4)) assert.deepEqual(t.instrument_track.common.send.map((s) => s.target_signal.index), [4]);
});

// ------------------------------------------------------------------ MIDI
test('multi/poly: identity, the four Mod Knobs, no factory SysEx', () => {
  const setup = obj('setup');
  for (const [code, label] of [[0x01, 'multi/poly'], [0x08, 'multi/poly module']]) {
    assert.match(def.describeIdentity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x6f, 1, code, 0, 1, 1, 2, 0, 0xf7]), new RegExp(`^${label} \\(OS`));
  }
  assert.deepEqual([...def.identity.family], [0x6f, 1]);
  const d = setup.init();
  const ccs = setup.params.filter((p) => /Mod Knob/.test(p.group) && p.send).map((p) => [].concat(p.send(127, { channel: 0, deviceId: 0 }, d)).flat(Infinity)[1]);
  assert.deepEqual(ccs.slice(0, 4), [24, 25, 26, 27]);
  assert.match(def.describeIdentity(def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]), /^multi\/poly \(OS/);
  assert.equal(MIDI.DEFAULT_CC.modKnobs.length, 4);
});

// ------------------------------------------------------------------ the wavetables
test('multi/poly: a wavetable file of its own, read back', () => {
  const w = def.wavetables;
  const frame = Float32Array.from({ length: 2048 }, (_, i) => Math.sin((i / 2048) * 2 * Math.PI));
  const bytes = w.files[0].write({ name: 'Two Sines', frameLength: 2048, frames: [frame, frame.map((x) => -x)] });
  assert.equal(F.readFile(bytes).ext.product, 'multipoly');
  const [t] = w.files[0].read(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  assert.equal(t.name, 'Two Sines');
  assert.deepEqual(t.frames[1][512], -1);
});

// ------------------------------------------------------------------ translation
test('multi/poly: a program through the common form and back keeps its filter and amp envelope', () => {
  const a = PROG.init();
  const cut = PROG.params.find((p) => p.group === 'Filter A' && p.label === 'Frequency' && !view(p, a).hidden);
  const v = view(cut, a);
  cut.set(a, Math.round((v.min + v.max) / 2));
  const out = PROG.fromCommon(PROG.toCommon(a));
  const b = out.data ?? out;
  assert.equal(M.kindOf(b), 'prog');
  const freq = (d) => PROG.toCommon(d).filter.cutoff;
  assert.ok(freq(a) > 0 && freq(a) < 1);
  assert.ok(Math.abs(freq(b) - freq(a)) < 0.02, `${freq(a)} -> ${freq(b)}`);
});

// ------------------------------------------------------------------ the firmware's own material (re/, never in tracked files)
const WORK = path.join(ROOT, 're/korg/multipoly/work');
const D = { ...DX, ...MP_DESC };
const have = (...names) => names.every((n) => fs.existsSync(path.join(WORK, n)));

// tree.txt: the objects its program's constructors make (a Program, a Performance, a patch), each value with its label,
// the number of its descriptor and its default; descriptors.json: every descriptor of the program
test('multi/poly: every setting its program shows is a setting here, with the same values', { skip: !have('tree.txt', 'descriptors.json') && 'the firmware (re/) is not here' }, () => {
  const own = new Map(JSON.parse(fs.readFileSync(path.join(WORK, 'descriptors.json'), 'utf8').replace(/-?Infinity|NaN/g, 'null')).map((d) => [d.id, d]));
  const part = {};
  let cur = null;
  for (const line of fs.readFileSync(path.join(WORK, 'tree.txt'), 'utf8').split('\n')) {
    const h = /^=====.*?\d+(Program|Performance|ProgramPatchMpx)E /.exec(line);
    if (h) { cur = part[h[1]] = { path: [], out: new Map() }; continue; }
    const m = cur && /^( +)(?:'(.*)' d(\S+) .* f\d|\[(.*?)\] )/.exec(line);
    if (!m) continue;
    cur.path.length = m[1].length / 2 - 1;
    if (m[4] !== undefined) cur.path.push(m[4]); else cur.out.set(`|${[...cur.path, m[2]].join('|')}`, m[3]);
  }
  const byPath = (o) => new Map(o.params.filter((p) => p.meta?.leaf?.upath).map((p) => [p.meta.leaf.upath, p.meta.leaf]));
  // what is not a sound's setting: meters, the unit's own marks, and the Dual Mono pan its pages do not offer
  const NOT = /I\/O Meters|Loading Performance Data|Solo Step Index|Fade Start$|Modulation Matrix|^\|(Patches\|0\|Object\|)?Name$|\|Object\|[01]\|(Random )?Pan$/;
  let n = 0;
  const bad = [];
  for (const [key, o, pre] of [['Program', PROG, ''], ['Performance', PERF, ''], ['ProgramPatchMpx', PROG, '|Patches|0|Object']]) {
    const map = byPath(o);
    for (const [p, id] of part[key].out) {
      if (NOT.test(pre + p)) continue;
      const leaf = map.get(pre + p);
      n++;
      if (!leaf) { bad.push(`${key}${p}: not here`); continue; }
      if (/^0x|^(87|396)$/.test(id)) continue; // made for its place (a list of sources, a step's number); a name; a wavetable
      const x = own.get(Number(id));
      const d = D[leaf.desc];
      if (leaf.desc !== 5000 + x.id && !(d.n === x.name && d.min === x.min && d.max === x.max)) bad.push(`${key}${p}: ${leaf.desc} for ${id}`);
    }
  }
  assert.deepEqual(bad.slice(0, 10), []);
  assert.ok(n > 1050, `${n} settings compared`);
});

// randomization.bin: the parts its Randomize button draws from (oscillators, filters, envelopes ...), each a stored
// message: [u32 name length, u32 length, name, data] ...
function* parts() {
  const b = fs.readFileSync(path.join(WORK, 'randomization.bin'));
  for (let i = 0; i < b.length;) {
    const k = b.readUInt32LE(i), n = b.readUInt32LE(i + 4);
    yield { name: b.toString('utf8', i + 8, i + 8 + k), bytes: new Uint8Array(b.subarray(i + 8 + k, i + 8 + k + n)) };
    i += 8 + k + n;
  }
}
test('multi/poly: the parts in its firmware read with a value of the unit\'s for everything they hold', { skip: !have('randomization.bin') && 'the firmware (re/) is not here' }, () => {
  const V = `patch.0.data<${VOICE}>.`;
  const index = (n) => MODULATORS.findIndex((m) => m[0] === n);
  const eg = index('Filter A Envelope'), lfo = index('Filter A LFO');
  const PUT = {
    MpxOscillator: ['osc.oscillator.0', 'Mpx.MpxOscillator', (v, m) => { v.osc.oscillator[0] = m; }], MpxOscGroup: ['osc', 'Mpx.MpxOsc', (v, m) => { v.osc = m; }],
    MpxNoise: ['osc.noise', 'Mpx.MpxOsc.Noise', (v, m) => { v.osc.noise = m; }], MpxRingMod: ['osc.ring_mod', 'Mpx.MpxOsc.RingMod', (v, m) => { v.osc.ring_mod = m; }],
    MpxSync: ['osc.sync', 'Mpx.MpxOsc.Sync', (v, m) => { v.osc.sync = m; }], MpxXMod: ['osc.xmod', 'Mpx.MpxOsc.XMod', (v, m) => { v.osc.xmod = m; }],
    Filter: ['filter.filter.0', 'Filter', (v, m) => { v.filter.filter[0] = m; }], Pitch: ['pitch', 'Pitch', (v, m) => { v.pitch = m; }],
    Amp: ['amp', 'VoiceAmp', (v, m) => { v.amp = m; }], 'Amp EG': ['amp_eg', 'ADSR', (v, m) => { v.amp_eg = m; }],
    ADSR: [`common.voice_modulator.${eg}.analog_adsr`, 'ADSR', (v, m) => { v.common.voice_modulator[eg].analog_adsr = m; }],
    LFO: [`common.voice_modulator.${lfo}.lfo`, 'LFO', (v, m) => { v.common.voice_modulator[lfo].lfo = m; }],
  };
  const init = M.unpack(PROG.init());
  const params = Object.fromEntries(Object.entries(PUT).map(([k, [at]]) => [k, PROG.params.filter((p) => p.meta?.leaf && !p.meta.leaf.key.includes('#') && p.meta.leaf.key.startsWith(`${V}${at}.`))]));
  const seen = new Map();
  const bad = [];
  let values = 0;
  for (const it of parts()) {
    const dir = it.name.split('/')[0];
    const k = (seen.get(dir) ?? 0);
    seen.set(dir, k + 1);
    if (!PUT[dir] || k % 15) continue; // one in 15 of the 11,285 (all of them: 160,480 values, none wrong, 2026-12-25)
    const [, type, put] = PUT[dir];
    const c = PB.readContainer(it.bytes);
    const prog = PB.decode(init.msg, 'Program');
    const voice = PB.decode(prog.patch[0].data, VOICE);
    put(voice, PB.decode(c.payloads[0].bytes, type));
    prog.patch[0].data = PB.encode(voice);
    const d = M.pack('prog', PB.encode(prog), init.info);
    const before = d.slice();
    const m = M.model(d);
    for (const p of params[dir]) {
      const leaf = p.meta.leaf;
      if (leaf.kind !== 'val' && leaf.kind !== 'src') continue;
      const raw = M.rawAt(m, leaf.segs);
      if (raw === undefined) continue;
      const u = p.get(d);
      values++;
      if (leaf.kind === 'src' ? u < 0 : Math.abs(Number(toStored(D[leaf.desc], u)) - Number(M.num(raw))) > Math.max(1e-4 * Math.abs(Number(M.num(raw))), 6e-4)) bad.push(`${it.name} ${p.key}: ${u} for ${raw}`);
      p.set(d, u);
    }
    if (!same(d, before)) bad.push(`${it.name}: changed by its own values`);
  }
  assert.deepEqual(bad.slice(0, 10), []);
  assert.equal([...seen.values()].reduce((a, b) => a + b, 0), 11379);
  assert.ok(values > 9000, `${values} values`);
});

// ------------------------------------------------------------------ the USB link, reads only
const ORIGIN = 'http://localhost:8020';
const A = '169.254.9.201';
const infoOf = (name) => PB.encode(PB.create('ObjectInfo', { name, uuid: new Uint8Array(16).fill(7) }));
const PERF_MSG = Buffer.from(M.unpack(M.initPerformance()).msg);
const PROG_MSG = Buffer.from(M.unpack(M.initProgram()).msg);

async function linkSetup() {
  const unit = new FakeUnit({ product: 'multipoly' });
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
    interfaces: () => [{ name: 'USB network', address: '169.254.5.142' }], profiles: [MULTIPOLY],
    mdns: async (list) => [{ name: 'Korg multi/poly 1', host: 'Korgmultipoly1.local', address: A, via: list[0]?.address }],
    resolver: async () => [], timing: { connectMs: 400, mdnsMs: 5 },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korgBridge] });
  const fetchFn = async (url, { signal, ...init } = {}) => (await bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('none', { status: 404 });
  const rec = { puts: [], errors: [], nav: [] };
  const g = Object.assign(new Emitter(), {
    def, entry: { id: 'korg-multipoly', maker: 'Korg', model: 'multi/poly' }, objectData: {}, rec, setBusy() {}, error: (e) => rec.errors.push(e), nav: (p) => rec.nav.push(p),
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    client: { hold: null }, host: { shell: {}, library: { put: async (e) => { rec.puts.push(e); return rec.puts.length; }, list: async () => [] } },
  });
  const link = T.LINK.linkOf(g, { korg: createKorgLink({ fetch: fetchFn }) });
  return { unit, g, link, rec, stop: async () => { link.close(); bridge.close(); await unit.stop(); } };
}

test('multi/poly link: list, a sound into its page, the edit buffer, the backup: only reads reach the unit', async () => {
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
    assert.ok(def.readFile('x.mpbackup', b.bytes).length >= 6);
    // a write session is refused by the bridge, and nothing that writes was ever sent
    await assert.rejects(t.link.korg.open(A, { writes: true }), (e) => e.reason === 'no-writes');
    for (const c of t.unit.log) assert.ok(!/Set|Import|ReadFromBuffer|CopyFromDatabase|Delete|Update|Reboot|Randomize|Quit|Rename|StartSystem/.test(`${c.method}`), `${c.service}.${c.method}`);
  } finally { await t.stop(); }
});

test('multi/poly link: the page draws, finds the unit and lists its library; Get opens a sound', async () => {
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
