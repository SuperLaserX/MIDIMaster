// 1010music nanobox Lemondrop and Fireball editors (js/devices/defs/1010music-nano-*.js): preset and settings files, every control, modulations,
// steps, the card, the translator. Against the units' own OS: 1010music-lemondrop-emu.test.js, 1010music-fireball-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _test as L } from '../js/devices/defs/1010music-lemondrop.js';
import { _test as B } from '../js/devices/defs/1010music-fireball.js';
import * as C from '../js/devices/defs/1010music-card.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const bytes = (t) => new TextEncoder().encode(t), text = (b) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);
const eq = (a, b, m) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), m ?? 'same bytes');
const shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, emit() {}, setBusy() {}, on() {} });

for (const [unit, T, own] of [['Lemondrop', L, 'grainosc'], ['Fireball', B, 'wavetable']]) {
  const { F, P, def, params } = T, par = (k) => params.find((p) => p.key === k), set = (d, k, v) => { const p = shown(d, par(k)); assert.ok(!p.hidden, `${k} is shown`); writeParam(d, p, v); }, get = (d, k) => readParam(d, par(k));
  const demos = () => { const c = def._parts.demoCard(); return c.presets.map((n) => F.readPreset(c.files[n], n)); };

  test(`${unit}: preset files there and back; damaged, older and other files refused; what is not known stays`, () => {
    for (const d of [F.newPreset('A'), ...demos()]) { const f = F.writePreset(d); assert.ok(F.isPresetFile(f)); eq(F.writePreset(F.readPreset(f, 'A')), f); assert.ok(F.isImage(d)); }
    const t = text(F.writePreset(F.newPreset())); assert.throws(() => F.readPreset(bytes(t.replace('version="4"', 'version="2"'))), /older OS/); eq(F.writePreset(F.readPreset(bytes(t.replace('version="4"', 'version="3"')))), bytes(t));
    for (const x of [new Uint8Array(0), bytes('<kit/>'), new Uint8Array(300), (T === L ? B : L).F.writePreset((T === L ? B : L).F.newPreset())]) { assert.equal(F.isPresetFile(x), false); assert.equal(def.files[0].identify(x), null); assert.throws(() => F.readPreset(x)); }
    const odd = text(F.writePreset(F.readPreset(bytes(t.replace('<params pitch', '<params future="7" pitch').replace('<midimap/>', '<midimap/><extra a="1"/>'))))); assert.match(odd, /future="7"/); assert.match(odd, /<extra a="1"/);
    const old = F.readPreset(bytes(t.replace('<sequence/>', '<sequence><event step="3" val="-250"/></sequence>').replace('filtenable="0"', 'fxtrigmode="1"'))); assert.equal(F.getStep(old, F.slot('seq'), 3), -250); assert.equal(F.get(old, F.slot('filt1'), 'filtenable'), 1);
    assert.equal(def.files[0].patches(F.writePreset(F.newPreset()), { name: `Bass 1${def._parts.cardOpts.single.ext}` })[0].name, 'Bass 1');
  });

  test(`${unit}: every control reads back as written, and every setting of a preset has one`, () => {
    assert.equal(new Set(params.map((p) => p.key)).size, params.length); const seen = new Set();
    P.setWaves([{ path: 'Samples\\A.wav', frames: 5000 }, { path: 'Samples\\B.wav', frames: 100 }]);
    for (let run = 0; run < 12; run++) {
      const d = F.newPreset(); d[3] = run % 11; F.setType(d, F.slot('fx1'), ['flangerdist', 'chorus', 'phaser'][run % 3]); F.setType(d, F.slot('fx2'), ['delay', 'reverb'][run % 2]);
      for (const k of ['lfo1.lfobeatsync', 'lfo2.lfobeatsync', 'fx2.dealybeatsync']) if (!shown(d, par(k)).hidden) set(d, k, run >> 1 & 1);
      if (T === L) for (const o of ['osc1', 'osc2']) { set(d, `${o}.grainbeatsync`, run >> 1 & 1); set(d, `${o}.grainliveinput`, run > 7 ? 1 : 0); set(d, `${o}.grainfreezemode`, run & 1); }
      for (let m = 0; m < 4; m++) { set(d, `m${m}.src`, F.readMod(d, P.partSlot(d), m)?.src ?? shown(d, par(`m${m}.src`)).options.at(-1)[0]); }
      for (const p0 of params) {
        const p = shown(d, p0); if (p.hidden || /\.dest$|^part$/.test(p.key)) continue; seen.add(p0.key);
        for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max, Math.round((p.min + p.max) / 2)]) { const x = Uint8Array.from(d); writeParam(x, p, v); assert.equal(readParam(x, p0), v, `${p.key} = ${v}`); }
        if (p.parse) for (const v of [p.min, p.max, 0]) assert.equal(p.format(p.parse(p.format(v))), p.format(v), p.key);
      }
    }
    assert.deepEqual(params.filter((p) => !seen.has(p.key) && !/^m\d+\./.test(p.key)).map((p) => p.key).filter((k) => k !== 'part'), []);
    const missing = F.slots.flatMap((s) => s.names.filter((n) => !par(`${s.key}.${n}`)).map((n) => `${s.key}.${n}`)).filter((k) => !/\.(wavesel|samstart)$|filt1\.filtparallel/.test(k));
    assert.deepEqual(missing, T === L ? ['unisonmode', 'unisondetune', 'unisonspread', 'unisonvcount'].map((n) => `main.${n}`) : []);
    if (T === L) { const d = F.newPreset(); set(d, 'osc1.file', 1); set(d, 'osc1.samstartpercent', 500); assert.equal(F.get(d, F.slot('osc1'), 'samstart'), 2500); set(d, 'osc1.file', 2); assert.equal(F.get(d, F.slot('osc1'), 'samstart'), 50); }
  });

  test(`${unit}: modulations: three for one setting, twelve a part, an LFO's rate under both its names in the file`, () => {
    const d = F.newPreset(); d[3] = 0; for (let m = 0; m < 12; m++) set(d, `m${m}.src`, shown(d, par(`m${m}.src`)).options.at(-1)[0]);
    const l = F.mods(d, F.slot('osc1')); assert.equal(l.length, T === L ? 12 : 9); assert.ok(Object.values(Object.groupBy(l, (m) => m.dest)).every((x) => x.length <= 3 && new Set(x.map((y) => y.slot)).size === x.length));
    set(d, 'm0.src', 0); assert.equal(F.mods(d, F.slot('osc1')).length, l.length - 1);
    F.writeMod(d, F.slot('lfo1'), 0, { src: 'env1', dest: 'lforate', slot: 0, chan: 0, cc: 0, amount: 300 }); const t = text(F.writePreset(d)); assert.match(t, /dest="lforate" src="env1"[^\n]*\n\s*<modsource dest="lforatebeatsync" src="env1"/);
    assert.equal(F.mods(F.readPreset(bytes(t)), F.slot('lfo1')).length, 1);
    set(d, 'lfo1.lforate', 900); set(d, 'lfo1.lfobeatsync', 1); assert.equal(get(d, 'lfo1.lforatebeatsync'), 6); set(d, 'lfo1.lforatebeatsync', 3); assert.equal(F.get(d, F.slot('lfo1'), 'lforate'), 3);
  });

  test(`${unit}: the card: single files, save with a question and read back, missing WAV files named, settings`, async () => {
    const g = device(), card = def._parts.demoCard(), { cardOpts, saveCard, readUnit, saveUnit } = def._parts; C.setCard(g, card); const name = card.presets[0];
    await C.openPreset(g, name, cardOpts); def._parts.syncWaves(g); assert.equal(F.presetName(g.objectData.preset), name); const d = Uint8Array.from(g.objectData.preset), said = [], asked = [];
    const api = (n, yes = true) => ({ g, data: d, form: async () => ({ name: n }), confirm: async (_t, m) => { asked.push(m); return yes; }, toast: (t) => said.push(t) });
    await saveCard(api('New one')); assert.ok(card.presets.includes('New one')); eq(card.files['New one'], F.writePreset(d)); assert.equal(asked.length, 0); assert.match(said.at(-1), /read back the same/);
    F.setFile(d, F.slot('osc1'), 'Samples\\Gone.wav'); await saveCard(api(name.toUpperCase())); assert.equal(asked.length, 1); assert.match(said.at(-1), /not on the card: Samples\\Gone\.wav/); assert.equal(await C.putBack(g), name);
    await readUnit(api('')); const s = Uint8Array.from(g.objectData.settings); F.putSetting(s, 'midircvprogchng', 1); await saveUnit({ ...api(''), data: s }); assert.equal(F.getSetting(F.readSettings(await card.readSettings()), 'midircvprogchng'), 1);
    const odd = bytes(text(F.writeSettings(s)).replace('<params ', '<params zzz="3" ').replace('<preset', '<preset name="x"')), back = text(F.writeSettings(s, odd)); assert.match(back, /zzz="3"/); assert.match(back, /name="x"/);
    // a real folder: presets in the top folder, by name
    const file = (n, b) => ({ kind: 'file', name: n, getFile: async () => new Blob([b]), createWritable: async () => ({ write: async (x) => { b = x; }, close: async () => {} }) }), ext = cardOpts.single.ext;
    const tree = { [`b${ext}`]: file(`b${ext}`, card.files['New one']), [`A${ext.toUpperCase()}`]: file(`A${ext.toUpperCase()}`, card.files['New one']), 'other.xml': file('other.xml', bytes('x')) };
    const root = { kind: 'directory', name: 'SD', entries: async function* () { yield* Object.entries(tree); }, getFileHandle: async (n) => (tree[n] ??= file(n, new Uint8Array(0))) };
    const c = await C.openFolder(root, cardOpts); assert.deepEqual(c.presets, ['A', 'b']); await c.writePreset('A', bytes('1')); assert.equal(text(await c.readPreset('A')), '1'); assert.equal(Object.keys(tree).length, 3); await c.writePreset('New', bytes('2')); assert.ok(tree[`New${ext}`]);
    await assert.rejects(C.openFolder({ ...root, entries: async function* () {} }, cardOpts), /No .* presets/);
  });

  test(`${unit}: translator: its own preset exactly, another instrument's sound part by part`, () => {
    for (const d of demos()) { const c = def.objects[0].toCommon(d); eq(F.writePreset(def.objects[0].fromCommon(c).data), F.writePreset(d)); assert.equal(c.osc.length, 3); }
    P.setWaves([{ path: 'Samples\\Warm Strings.wav', frames: 9 }]);
    const { data: d, report: r } = def.objects[0].fromCommon({ name: 'X', osc: [{ wave: 'square', coarse: -12, fine: 5, level: 0.8 }, { wave: 'rom:Warm Strings', level: 0.5 }, { wave: 'saw', level: 1 }], filter: { type: 'bpf', cutoff: 0.5, resonance: 0.2, envDepth: 0.4, env: { attack: 0.1, decay: 0.2, sustain: 0.3, release: 0.4 } }, amp: { env: { attack: 0, decay: 1, sustain: 1, release: 0.5 } }, lfo: [{ wave: 'sine', rate: 0.7 }], voice: { mode: 'mono', bendUp: 12 }, effects: { modulation: { type: 'chorus', level: 0.3 }, delay: { type: 'delay', level: 0.4, time: 0.5 }, reverb: { type: 'reverb', level: 0.5 } } });
    const g = (k, n) => F.get(d, F.slot(k), n); assert.deepEqual([g('osc3', 'waveform'), g('osc3', 'pitch'), g('osc3', 'level'), g('filt1', 'filtertype'), g('filt1', 'filtenable'), g('filt1', 'cutoff'), g('env1', 'envrel'), g('env2', 'envsus'), g('lfo1', 'lfowave'), g('main', 'midibend')], [2, -11950, 800, 2, 1, 500, 500, 300, 4, 12]);
    assert.equal(F.fileOf(d, F.slot('osc1')), 'Samples\\Warm Strings.wav'); assert.equal(F.typeOf(d, F.slot('fx1')), 'chorus'); assert.equal(F.typeOf(d, F.slot('fx2')), 'delay'); assert.ok(r.dropped.length >= 3); assert.ok(F.isPresetFile(F.writePreset(d))); void own;
    const sim = def.simulate(); sim.handle([0xc0, 4]); assert.equal(sim.state.program, 4);
  });
}
