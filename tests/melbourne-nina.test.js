// Melbourne Instruments Nina: the preset files, the controls, the bank, the controllers and the shared model. The maker's own files (re/nina, read at run
// time, not in the repo) come back value for value; those tests skip without them. The unit's own program: melbourne-nina-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import { sineTable } from '../js/core/wavetable/table.js';
import { tableToWav } from '../js/core/wavetable/files.js';
import def, { demoBank } from '../js/devices/defs/melbourne-instruments-nina.js';
import * as D from '../js/devices/defs/melbourne-nina-data.js';
import * as X from '../js/devices/defs/melbourne-nina-protocol.js';
import * as S from '../js/devices/defs/melbourne-nina-sound.js';
import * as K from '../js/devices/defs/melbourne-nina-bank.js';
import * as P from '../js/devices/defs/melbourne-nina-pattern.js';
import * as L from '../js/devices/defs/melbourne-nina-layers.js';
import { seqGroove, trackGroove, demoPattern, patternBankFile, PATTERN_FILE } from '../js/devices/defs/melbourne-nina-pages.js';
import { toCommon, fromCommon } from '../js/devices/defs/melbourne-nina-translate.js';

const DIR = process.env.MM_NINA ? new URL(process.env.MM_NINA) : new URL('../re/nina/', import.meta.url), have = existsSync(fileURLToPath(new URL('banks', DIR))), skip = have ? false : 'needs re/nina', bytesOf = (p) => new Uint8Array(readFileSync(new URL(p, DIR)));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), text = (b) => new TextDecoder().decode(b), par = (k) => { const p = S.PARAMS.find((x) => x.key === k); assert.ok(p, k); return p; }, shownBy = (d, p) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });
const set = (d, k, v) => writeShown(d, par(k), v, {}), get = (d, k) => readParam(d, par(k)), shows = (d, k) => formatParam(shownBy(d, par(k)), get(d, k));
class Editor extends Emitter { constructor() { super(); this.objectData = {}; } setObjectData(k, d) { this.objectData[k] = d; } setBusy() {} }
/** Every control: reads, writes the same back without a change, shows a text, and takes its own text. */
function controls(d, where) {
  for (const p of S.PARAMS) {
    const v = readParam(d, p), q = shownBy(d, p), y = Uint8Array.from(d), t = formatParam(q, v); writeShown(y, p, v, {}); assert.ok(same(d, y), `${where} ${p.key}`); assert.doesNotMatch(String(t), /undefined|NaN/, `${where} ${p.key}`);
    if (q.options) assert.ok(q.options.some((o) => o[0] === v), `${where} ${p.key}: ${v}`); else if (t !== '-') { const back = parseParam(q, t); assert.equal(formatParam(p, back), t, `${where} ${p.key}`); }
  }
}

test('every control reads and writes, has a card, and changes only its own value', () => {
  const d = X.initPatch(); controls(d, 'init'); assert.equal(new Set(S.PARAMS.map((p) => p.key)).size, S.PARAMS.length);
  const j = (x) => { const o = JSON.parse(text(X.writePatch(x))); return X.LISTS.flatMap((l) => o[l].map((e) => `${l} ${e.path} ${e.value ?? e.str_value}`)); }, was = j(d);
  for (const p of S.PARAMS) {
    assert.ok(S.LAYOUT.some((l) => l.group === p.group), p.key); if (/^m(state|source)$/.test(p.key)) continue;
    const y = Uint8Array.from(d), v = readParam(d, p), to = p.options ? p.options.find((o) => o[0] !== v)[0] : p.min + Math.round((p.max - p.min) * (v > (p.min + p.max) / 2 ? 0.25 : 0.75)); writeShown(y, p, to, {}); assert.equal(j(y).filter((x, i) => x !== was[i]).length, 1, p.key);
  }
});
test('a list stores place / places; a number between two places shows the unit\'s place and stays; knobs show the unit\'s numbers', () => {
  const d = X.initPatch(), v = (p, l = X.STATE_A) => X.valueOf(d, l, p); set(d, 'a_lfo_shape', 4); assert.equal(v('~LFO_Shape'), Math.fround(4 / 6)); set(d, 'a_macro_osc_type', 44); assert.equal(v('~Macro_Osc_Type'), Math.fround(44 / 45)); set(d, 'c_arp_enable', 1); assert.equal(v('/arp/enable', X.COMMON), 1);
  X.setValue(d, X.STATE_A, '~Noise_Mode', 0.010204081423580647); assert.equal(shows(d, 'a_noise_mode'), 'White'); set(d, 'a_noise_mode', get(d, 'a_noise_mode')); assert.equal(v('~Noise_Mode'), 0.010204081423580647); set(d, 'a_noise_mode', 2); assert.equal(shows(d, 'a_noise_mode'), 'Pink');
  X.setValue(d, X.STATE_A, '~VCF_Cutoff', 0.26657146215438843); assert.equal(shows(d, 'a_vcf_cutoff'), '27'); set(d, 'a_vcf_cutoff', get(d, 'a_vcf_cutoff')); assert.equal(v('~VCF_Cutoff'), 0.26657146215438843, 'the number in the file'); set(d, 'a_vcf_cutoff', parseParam(par('a_vcf_cutoff'), '20.25')); assert.equal(v('~VCF_Cutoff'), Math.fround(0.2025)); assert.equal(parseParam(par('a_vcf_cutoff'), '101'), null);
  assert.equal(shows(d, 'a_vco_1_tune_fine'), '0 cents'); set(d, 'a_vco_1_tune_fine', parseParam(par('a_vco_1_tune_fine'), '-7')); assert.ok(Math.abs(v('~VCO_1_Tune_Fine') - 0.495) < 1e-7); assert.equal(shows(d, 'a_vco_1_tune_fine'), '-7 cents'); assert.equal(S.placeOf(1, 5), 4); assert.equal(S.placeOf(0.0999, 5), 0); assert.equal(S.placeOf(0.1001, 5), 1);
});
test('the matrix shows the source and the state that are chosen', () => {
  const d = X.initPatch(); set(d, 'mstate', X.STATE_B); set(d, 'msource', 0); set(d, 'm_filter_cutoff', 8000); assert.equal(X.valueOf(d, X.STATE_B, '~VCF_Env_Mod'), Math.fround(0.9), 'EG1 to the cutoff has a path of its own'); assert.equal(X.valueOf(d, X.STATE_A, '~VCF_Env_Mod'), 0.5);
  set(d, 'msource', 9); set(d, 'm_lfo_1_gain', 10000); assert.equal(X.valueOf(d, X.STATE_B, '~Mod_Modwheel:LFO_1_Gain'), 1); assert.ok(shownBy(d, par('msource')).options.some((o) => o[1] === 'MOD: 1 in use'));
});
test('files: what the editor does not know stays, in its place; no preset is refused quietly', () => {
  const j = JSON.parse(text(X.writePatch(X.initPatch('A')))); j.common.splice(3, 0, { path: '/new/thing', value: 0.5 }); j.state_a.push({ path: '/x', str_value: 'y', z: 1 }); j.state_b[0].value = 0.123456789; j.common.push({ path: '/daw/main/ninavst/Morph_Value', value: 0.25 }); j.more = { a: [1] };
  const d = X.readPatch(JSON.stringify(j), 'A'); assert.deepEqual(JSON.parse(text(X.writePatch(d))), j); set(d, 'c_morph_value', 5000); assert.equal(X.valueOf(d, X.COMMON, '~Morph_Value#2'), 0.5, 'a path that is there twice');
  for (const t of ['', '{', '{}', '[]', '{"common":[],"state_a":[],"state_b":[]}']) assert.equal(X.readPatch(t), null, t);
});
test('the maker\'s presets: value for value, in the same order, with every control', { skip }, async () => {
  let n = 0, exact = 0; const sound = JSON.parse(text(bytesOf('fs/home/root/nina/INIT_PATCH.json'))); assert.deepEqual(JSON.parse(text(X.writePatch(X.readPatch(JSON.stringify(sound))))), sound);
  for (const f of readdirSync(new URL('banks/', DIR)).filter((x) => /^NINA_BANK/.test(x))) {
    const { bank, left } = await K.readBank(bytesOf(`banks/${f}`), f); assert.deepEqual(left, [], f); assert.equal(K.bankFile(bank), f);
    for (const [no, k] of bank.items) { const d = X.readPatch(k.bytes, k.name), out = X.writePatch(d), a = JSON.parse(text(k.bytes)), b = JSON.parse(text(out)); assert.deepEqual(b, a, `${f} ${no}`); for (const l of X.LISTS) assert.deepEqual(b[l].map((e) => e.path), a[l].map((e) => e.path)); if (text(out) === text(k.bytes)) exact++; if (no % 5 === 0) controls(d, `${f} ${no}`); n++; assert.ok(K.cleanName(k.name, 60) === k.name, k.name); }
    const again = await K.readBank(K.writeBank(bank), K.bankFile(bank)); assert.equal(again.bank.items.size, bank.items.size); assert.ok([...bank.items].every(([i, k]) => same(k.bytes, again.bank.items.get(i).bytes)));
  }
  assert.ok(n >= 100 && exact >= 100, `${exact} of ${n} byte for byte`);
});
test('the names and lists are those of the unit\'s own tables; the paths are those of its files and its plug-in', { skip }, () => {
  const rows = []; (function walk(o) { if (o && typeof o === 'object') { if (o.param_path) rows.push(o); else Object.values(o).forEach(walk); } })(JSON.parse(text(bytesOf('fs/home/root/nina/param_attributes.json')))); const at = (p) => rows.find((r) => r.param_path === D.full(p)); let lists = 0;
  for (const r of [...D.STATE_ROWS, ...D.COMMON_ROWS].filter((x) => x.list)) {
    const a = at(r.p), own = a?.display_strings ?? a?.value_tags; assert.equal(r.list.length, a?.num_positions, r.p); lists++;
    r.list.forEach((t, i) => { const want = own?.[i]?.string; if (want && !/Semitone/.test(r.p)) assert.equal(t, want, r.p); else if (want) assert.ok(t.endsWith(want), r.p); else assert.equal(parseInt(t, 10), i + (a.display_range_min ?? 0), r.p); });
  }
  assert.ok(lists >= 40); for (const r of [...D.STATE_ROWS, ...D.COMMON_ROWS].filter((x) => x.shows)) { const a = at(r.p); if (a?.display_range_min !== undefined) assert.deepEqual(r.shows.slice(0, 2), [a.display_range_min, a.display_range_max], r.p); }
  const names = new Set(Object.values(JSON.parse(text(bytesOf('params.json')))).flat().map((x) => x[1].replace(/[\s_]/g, '').toLowerCase())), missing = D.STATE_ROWS.filter((r) => r.p[0] === '~' && !names.has(r.p.slice(1).replace(/_/g, '').toLowerCase())).map((r) => r.p); assert.deepEqual(missing, []);
  const cc = JSON.parse(text(bytesOf('fs/home/root/nina/param_map.json'))), mapped = new Set(JSON.stringify(cc).match(/\/mid\/cc\/0\/\d+/g).map((x) => Number(x.split('/').pop()))); assert.deepEqual(D.CONTROLLERS.map((c) => c[0]).filter((c) => !mapped.has(c)), []);
  const factory = text(bytesOf('fs/home/root/nina/scripts/factoryWtList.py')).match(/"([^"]+)\.wav"/g).map((x) => x.slice(1, -5)); assert.deepEqual(D.FACTORY_WAVES, factory);
});
test('the bank: a question before a preset is replaced, Put back, empty names and names of empty places refused', async () => {
  const g = new Editor(), yes = { confirm: async () => true }; K.setBank(g, demoBank()); const b = K.bankOf(g), was = b.items.get(2).bytes, d = X.setName(X.initPatch(), 'NEW_ONE');
  assert.equal(await K.savePreset(g, d, 2, { confirm: async () => false }), null); assert.equal(b.items.get(2).bytes, was); assert.equal(await K.savePreset(g, d, 2, yes), '002 NEW_ONE'); assert.equal(K.putBack(g), '002'); assert.equal(b.items.get(2).bytes, was);
  assert.equal(await K.savePreset(g, d, 90, { confirm: async () => assert.fail('nothing to replace') }), '090 NEW_ONE'); K.clearPreset(g, 90); assert.equal(b.items.has(90), false); K.putBack(g); assert.ok(b.items.has(90)); assert.equal(await K.savePreset(g, d, 128, yes), null);
  for (const n of ['BLANK', 'BASIC', '']) await assert.rejects(K.savePreset(g, X.setName(X.initPatch(), n), 5, yes)); assert.equal(K.openPreset(g, 1), g.objectData.patch); assert.throws(() => K.openPreset(g, 50));
  b.name = 'my; bank `x` 1'; assert.equal(K.bankFile(b), 'NINA_BANK_MY_BANK_X_1.zip'); assert.equal(await K.readBank(Uint8Array.of(1, 2, 3)), null);
});
test('wavetables go into the bank as 16-bit WAV and come back; the names of the unit are taken', async () => {
  const g = new Editor(), t = sineTable(2048, 'My Table'), w = def.wavetables; K.setBank(g, demoBank()); await w.send(g, t, '+'); assert.deepEqual([...K.bankOf(g).waves.keys()], ['My_Table']); const back = await w.read(g, 'My_Table'); assert.equal(back.frames.length, 1); assert.ok(back.frames[0].every((x, i) => Math.abs(x - t.frames[0][i]) < 1e-4));
  const { bank } = await K.readBank(K.writeBank(K.bankOf(g)), 'NINA_BANK_X.zip'); assert.equal(bank.waves.size, 1); const d = X.initPatch(), list = shownBy(d, par('a_wave')).options; assert.ok(list.some((o) => o[1] === 'My_Table')); set(d, 'a_wave', list.find((o) => o[1] === 'My_Table')[0]); assert.equal(X.waveOf(d, X.STATE_A), 'My_Table'); assert.equal(X.waveOf(d, X.STATE_B), 'WT_SINE');
  assert.throws(() => K.putWave(g, 'Harmonics', new Uint8Array(4))); const edit = new Uint8Array(tableToWav({ name: 'x', frameLength: 256, frames: Array.from({ length: 64 }, () => sineTable(256).frames[0]) }, { bits: 16 })), e = def._test.waveTable(edit, 'x'); assert.deepEqual([e.frames.length, e.frames[0].length], [64, 2048]);
  K.setBank(g, K.newBank()); await K.savePreset(g, d, 1); assert.deepEqual(K.missingWaves(K.bankOf(g)), ['My_Table']);
});
test('controllers: one message each, unknown until set; bank and program', async () => {
  const live = def.objects.find((o) => o.key === 'live'), d = live.init(), p = live.params.find((x) => x.key === 'cc29'); assert.deepEqual(live.sendAll.build(d, { channel: 0 }), []); writeShown(d, p, 100, {}); assert.deepEqual(live.sendAll.build(d, { channel: 3 }), [[0xb3, 29, 100]]); assert.equal(live.receive([0xb0, 29, 5], d, { channel: 0 })[2 * live.params.indexOf(p) + 1], 5);
  const sent = []; await live.actions.find((a) => /preset/.test(a.label)).run({ ctx: { channel: 1 }, form: async () => ({ bank: '3', n: '8' }), send: (m) => sent.push(m), setData() {} }); assert.deepEqual(sent, [[0xb1, 0, 2], [0xc1, 7]]);
  const q = live.params.find((x) => x.key === 'cc45'), e = live.receive([0xb0, 45, 100], live.init(), { channel: 0 }), view = shownBy(e, q); assert.equal(formatParam(view, readParam(e, q)), 'I + II'); assert.deepEqual(view.options.map((o) => o[0]), [0, 22, 64]); const c = live.receive([0xb0, 31, 0], live.init(), { channel: 0 }), m = live.params.find((x) => x.key === 'cc31'); assert.equal(formatParam(shownBy(c, m), readParam(c, m)), '-100');
  for (const o of def.objects) if (o.key === 'patch') { assert.equal(o.sendAll, undefined); assert.equal(o.notLive, true); }
});
test('the shared model: a preset comes back whole; another sound goes into both states', () => {
  for (const k of demoBank().items.values()) { const d = X.readPatch(k.bytes, k.name), c = toCommon(d); assert.doesNotMatch(JSON.stringify(c), /null|NaN/); assert.ok(same(fromCommon(c).data, d)); }
  const { data: d, report } = fromCommon({ model: 1, kind: 'patch', name: 'Big Bass!', voice: { mode: 'mono', bendUp: 7 }, osc: [{ wave: 'saw', coarse: -12, level: 1 }, { wave: 'square', coarse: 7, fine: 5, level: 0.5 }, { wave: 'noise', level: 0.2 }], filter: { type: 'lpf', cutoff: 0.4, resonance: 0.3, envDepth: 0.5, env: { attack: 0, decay: 0.4, sustain: 0.2, release: 0.1 } }, amp: { level: 1, env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } }, lfo: [{ wave: 'square', rate: 0.3, target: 'cutoff', depth: 0.2 }], effects: { reverb: { type: 'reverb', level: 0.3 } } });
  assert.equal(X.nameOf(d), 'BIG_BASS'); const c = toCommon(d); assert.deepEqual(c.osc.map((o) => [o.wave, o.coarse]), [['saw', -12], ['square', 7], ['noise', undefined]]); assert.equal(c.osc[1].fine, 5); assert.equal(c.voice.mode, 'mono'); assert.equal(c.voice.bendUp, 7); assert.equal(c.lfo[0].wave, 'square'); assert.equal(c.filter.envDepth, 0.5); assert.equal(X.valueOf(d, X.STATE_B, '~Mod_LFO_1:Filter_Cutoff'), Math.fround(0.6)); assert.ok(report.mapped.length > 8); controls(d, 'from another instrument');
});
const note = (step, n, more = {}) => ({ part: 'x', tick: step * P.STEP, note: n, vel: 100, gate: P.GATE, ...more }), copy = (j) => structuredClone(j);
test('pattern steps: up to three notes, one velocity, gate, chance and timing; what is not edited stays digit for digit', () => {
  const j = P.initPattern(), steps = () => Array.from({ length: P.STEPS }, (_, i) => [P.stepAt(j, 1, i), P.stepAt(j, 1, i, 'params')].join()); P.setStep(j, 1, 20, '3C0407FF0000000C00000000000000001111'); const was = steps();
  assert.equal(P.putEvents(j, 1, P.trackEvents(j, 1)).left, 0); assert.deepEqual(steps(), was); assert.equal(P.putEvents(j, 1, { length: 384, events: [note(0, 60), note(0, 64), note(0, 53), note(0, 70), note(2, 61, { tick: 2 * 24 + 6 }), { part: 'x', tick: 24, ctl: 22, value: 0x8000 }] }).left, 1);
  assert.deepEqual([P.stepAt(j, 1, 0), P.stepAt(j, 1, 2), P.stepAt(j, 1, 1, 'params')], ['40FCF5640000000C00000000000000001111', '3D0000640000000C00000000000002001100', '01001600008000']); assert.equal(P.stepAt(j, 1, 20), '3C0407FF0000000C00000000000000001111', 'past the length');
  const { events, length } = P.trackEvents(j, 1); P.putEvents(j, 1, { length, events: events.map((e, i) => (i === 1 ? { ...e, vel: 7 } : e)) }); assert.deepEqual(P.trackEvents(j, 1).events.slice(0, 3).map((e) => e.vel), [7, 7, 7], 'the velocity belongs to the step');
  P.putEvents(j, 1, { length, events: [note(3, 40, { tie: 1 })] }); assert.equal(P.stepAt(j, 1, 3), '280000640000000C00000000000000001100'.replace('0000000C', '7FFFFFFE')); assert.equal(P.stepAt(j, 1, 0).at(32), '0'); assert.equal(P.stepAt(j, 1, 1, 'params'), '00'); assert.deepEqual(P.notesOf(P.stepOf('3C0400640000000C00000000000000001010')), [], 'no root note: silent');
});
test('the 16-step sequencer: ties, rests, chords; nothing changes without an edit', () => {
  const n = (...a) => a.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('').padEnd(24, 'F'), t = [`00${n(60, 64)}`, `10${n()}`, `80${n(62)}`, `40${n(1)}`, `20${n(2)}`, `00${n(65)}`, ...Array(10).fill(`00${n()}`)], e = P.seqEvents(t, 8);
  assert.deepEqual(e.map((x) => [x.tick / 24, x.note, x.gate]), [[0, 60, 12], [0, 64, 12], [2, 62, 60], [5, 65, 12]]); assert.deepEqual(P.seqTexts(t, 8, e), { texts: t, left: 0 }); const r = P.seqTexts(t, 8, [{ tick: 0, note: 50, gate: 36 }, { tick: 24, note: 51, gate: 12 }]); assert.equal(r.left, 1); assert.deepEqual(r.texts.slice(0, 3), [`80${n(50)}`, `20${n()}`, `00${n()}`]);
  const g = new Editor(); g.objectData.patch = X.initPatch(); const gr = seqGroove(g).groove.patterns, p = gr.open(); assert.equal(p.length, 16 * 24); gr.keep(null, null, 0, { ...p, length: 96, events: [{ part: 'x', tick: 24, note: 60, vel: 127, gate: 12 }] }); assert.equal(X.seqStep(g.objectData.patch, 1), `00${n(60)}`); assert.equal(X.valueOf(g.objectData.patch, X.COMMON, '/seq/num_steps'), Math.fround(3 / 16));
});
test('pattern and layer files: our own load again; a preset goes into a track and out; the restore file has the folder that the unit looks for', async () => {
  const j = demoPattern(), again = P.readPattern(P.writePattern(j)); assert.deepEqual(again, j); const d = X.setName(X.initPatch(), 'MY_SOUND'); X.setValue(d, X.STATE_A, '~VCF_Cutoff', 0.25); P.setPreset(again, 2, d); assert.equal(P.presetName(again, 2), 'MY_SOUND'); assert.equal(X.valueOf(P.presetOf(again, 2), X.STATE_A, '~VCF_Cutoff'), 0.25); assert.equal(P.readPattern(X.writePatch(d)), null); assert.equal(X.readPatch(P.writePattern(j)), null);
  const b = K.newBank('X'); b.items.set(5, { name: 'ONE', j: again, edited: true }); const z = await K.readBank(patternBankFile(b), K.bankFile(b, PATTERN_FILE), P.readPattern); assert.equal(z.bank.name, 'X'); assert.deepEqual(P.readPattern(z.bank.items.get(5).bytes), again); assert.equal(await K.readBank(patternBankFile(b), 'x.zip'), null, 'no presets in it');
  const l = L.initLayers(); L.layerOf(l, 1).patch_num = 9; const file = L.writeBackup(new Map([[7, { name: 'SPLIT', j: l }]])), back = await L.readBackup(file, L.BACKUP); assert.deepEqual([...back.items], [[7, { name: 'SPLIT', j: l }]]); assert.match(new TextDecoder('latin1').decode(file), /presets\/patches\/PK/); assert.equal(L.readLayers(P.writePattern(j)), null);
});
test('the maker\'s patterns: number for number, and every track keeps its steps', { skip }, async () => {
  let n = 0; assert.ok(P.readPattern(bytesOf('fs/home/root/nina/INIT_PATTERN.json'))); assert.ok(L.readLayers(bytesOf('fs/home/root/nina/ONE_LAYER.json')));
  for (const f of readdirSync(new URL('banks/', DIR)).filter((x) => /^NINA_PATTERN/.test(x))) {
    const { bank, left } = await K.readBank(bytesOf(`banks/${f}`), f, P.readPattern); assert.deepEqual(left, []); assert.equal(K.bankFile(bank, PATTERN_FILE), f);
    for (const x of bank.items.values()) { const j = P.readPattern(x.bytes), was = copy(j); for (let t = 0; t < 4; t++) { assert.equal(P.putEvents(j, t, P.trackEvents(j, t)).left, 0); assert.ok(P.presetOf(j, t)); } assert.deepEqual(j, was, x.name); assert.deepEqual(JSON.parse(text(P.writePattern(j))), was); n++; }
  }
  assert.ok(n >= 26);
});
test('the pages open, and the pattern views take a track', () => {
  const g = new Editor(), j = demoPattern(), gr = trackGroove(g, j, 2); g.objectData.patch = X.initPatch(); const p = gr.groove.patterns.open(); assert.equal(p.length, 384); assert.deepEqual(gr.groove.motion.controls(p).map((c) => [c.key, c.label, c.format(0x8000)]), [[22, 'Filter: Cutoff', '50']]);
  let edits = 0; trackGroove(g, j, 2, () => edits++).groove.patterns.keep(null, null, 0, { ...p, events: [] }); assert.equal(edits, 1); assert.equal(P.trackEvents(j, 2).events.length, 0); assert.deepEqual(def.pages.map((x) => x.key), ['bank', 'steps', 'patterns', 'layers']); assert.equal(P.LOCKS.length, 41); for (const k of P.LOCKS) assert.ok(S.rowOf(k).label, k);
});
