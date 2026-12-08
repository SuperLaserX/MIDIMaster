// Test cases for tools/dreadbox/typhon_check.py: Typhon presets encoded by the editor's codec, with every value the
// editor set and that value's tag path (so the check finds it in the firmware's own nanopb struct).
// usage: node tools/dreadbox/typhon_cases.mjs OUT.json
import { writeFileSync } from 'node:fs';
import * as P from '../../js/devices/defs/dreadbox-typhon-preset.js';
import { initPreset } from '../../js/devices/defs/dreadbox-typhon.js';

// key -> [tag, index?, tag, ...] (an index after a repeated field)
const TAGS = new Map();
(function walk(fields, prefix, path) {
  for (const [tag, name, type, extra] of fields) {
    const key = prefix + name;
    if (type === 'm') { walk(extra, key + '.', [...path, tag]); continue; }
    if (type === 'rf') { for (let k = 0; k < P.MAX_REPEATED; k++) TAGS.set(`${key}[${k}]`, { path: [...path, tag, k], type: 'f' }); continue; }
    if (type === 'rm') { for (let k = 0; k < P.MAX_REPEATED; k++) walk(extra, `${key}[${k}].`, [...path, tag, k]); continue; }
    TAGS.set(key, { path: [...path, tag], type });
  }
})(P.PRESET, '', []);

// the tag path of a repeated field itself (its first entry's path without the index, and the leaf tag for messages)
const repeatedPath = (k) => (TAGS.has(`${k}[0]`) ? TAGS.get(`${k}[0]`).path.slice(0, -1)
  : [...TAGS.entries()].find(([key]) => key.startsWith(`${k}[0].`))[1].path.slice(0, -2));

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const cases = [];
function add(name, d, keys, expectImport = P.importIssues(d).length === 0) {
  const payload = P.encodePayload(d);
  const want = {};
  for (const k of keys) want[k] = { ...TAGS.get(k), value: P.get(d, k) };
  cases.push({ name, expectImport, issues: P.importIssues(d).slice(0, 5), frame: Buffer.from(P.encodeFrame(d)).toString('hex'), payload: Buffer.from(payload).toString('hex'), want,
    counts: [...P.REPEATED.keys()].map((k) => ({ path: repeatedPath(k), key: k, n: P.count(d, k) })).filter((c) => c.n) });
}

// 1. every scalar field set (repeated fields full: 64 step levels per modulator, 64 notes)
{
  const d = P.emptyModel(200);
  const keys = [];
  for (const [key, f] of P.FIELDS) {
    let v;
    if (f.type === 's') v = 'ABC+-%*.';
    else if (f.type === 'f') v = Math.fround(rnd());
    else if (f.type === 'b') v = 1;
    else if (f.type === 'i') v = Math.round(rnd() * 24) - 12;
    else if (f.type === 'e') v = Math.floor(rnd() * 4) + 1;
    else v = Math.floor(rnd() * 200) + 1;
    if (key === 'id') v = 200;
    P.set(d, key, v);
    keys.push(key);
  }
  add('every field', d, keys);
}
// 2. a sparse preset: only some fields present, short repeated lists, a negative pitch-wheel value
{
  const d = P.emptyModel(5);
  const keys = ['id', 'name', 'vcf.input_cutoff', 'vcos.input_waveform', 'modulator2.input_level', 'modulator2.step_sequencer_levels[0]',
    'modulator2.step_sequencer_levels[1]', 'modulator2.step_sequencer_levels[2]', 'sequencer.note_settings[0].gate',
    'sequencer.note_settings[1].semitone_index', 'sequencer.bpm', 'pitch_wheel.semitones', 'fx3.type', 'legato', 'glide_mode'];
  P.setName(d, 'ATHENA');
  P.set(d, 'vcf.input_cutoff', 0.5); P.set(d, 'vcos.input_waveform', 0.125); P.set(d, 'modulator2.input_level', 0.75);
  P.set(d, 'modulator2.step_sequencer_levels[0]', 0); P.set(d, 'modulator2.step_sequencer_levels[1]', 0.25);
  P.set(d, 'modulator2.step_sequencer_levels[2]', 1);
  P.set(d, 'sequencer.note_settings[0].gate', 0.5); P.set(d, 'sequencer.note_settings[1].semitone_index', 11);
  P.set(d, 'sequencer.bpm', 120); P.set(d, 'pitch_wheel.semitones', -7); P.set(d, 'fx3.type', 4); P.set(d, 'legato', 1); P.set(d, 'glide_mode', 1);
  add('sparse', d, keys);
}
// 3. empty (only the slot)
add('only the id', P.emptyModel(255), ['id']);
// 4. the editor's new preset (complete, as the unit's own)
{
  const d = initPreset(64);
  add('init preset', d, ['id', 'name', 'vcf.input_cutoff', 'sequencer.bpm', 'sequencer.step_count', 'modulator1.mode', 'settings.input_vca_level']);
}
// 5. every value random, made complete (32 steps and notes, no old fields)
{
  const d = P.emptyModel(77);
  for (const [key, f] of P.FIELDS) {
    if (f.type === 'f') P.set(d, key, Math.fround(rnd()));
    else if (f.type === 'e') P.set(d, key, Math.floor(rnd() * 4));
    else if (f.type === 'b') P.set(d, key, rnd() > 0.5 ? 1 : 0);
  }
  P.set(d, 'pitch_wheel.semitones', 5); P.set(d, 'sequencer.bpm', 133); P.set(d, 'sequencer.step_count', 12); P.setName(d, 'RANDOM');
  const c = P.complete(d);
  const keys = [...P.FIELDS.keys()].filter((k) => P.has(c, k) && !/\[(3[2-9]|[4-6]\d)\]/.test(k));
  add('random, complete', c, keys);
}
// 6. an older preset: the old key track list, old LFO / random rates and delay times, made complete by the editor
{
  const d = initPreset(10);
  const old = Uint8Array.from(d);
  P.set(old, 'key_track.old_destination_levels.cut_level', 0.75);
  add('init + old key track list (refused)', old, ['id']);
}

writeFileSync(process.argv[2], JSON.stringify({ cases }, null, 1));
console.log(cases.map((c) => `${c.name}: ${c.payload.length / 2} bytes, ${Object.keys(c.want).length} values`).join('\n'));

// 7. every field and message left out of the init preset, one at a time: the unit's verdict must be the editor's
// (importIssues); written as a separate list (payload and expected verdict only)
{
  const base = initPreset(20);
  const ablate = [];
  const one = (label, d) => ablate.push({ name: label, payload: Buffer.from(P.encodePayload(d)).toString('hex'), expectImport: P.importIssues(d).length === 0 });
  for (const [key, f] of P.FIELDS) {
    if (f.present == null || !P.has(base, key)) continue;
    const d = Uint8Array.from(base); d[f.present] = 0; one(`without ${key}`, d);
  }
  for (const [m, at] of P.MESSAGES) { if (!base[at]) continue; const d = Uint8Array.from(base); d[at] = 0; one(`without message ${m}`, d); }
  for (const r of P.REPEATED.keys()) { const d = Uint8Array.from(base); P.setCount(d, r, 31); one(`${r}: 31 entries`, d); }
  // FX1 as the bit crusher: its own fields, the distortion's
  const crush = Uint8Array.from(base); P.set(crush, 'fx1.type', 1);
  one('fx1 decimator', crush);
  for (const [key, f] of P.FIELDS) {
    if (!key.startsWith('fx1.') || f.present == null || !P.has(crush, key)) continue;
    const d = Uint8Array.from(crush); d[f.present] = 0; one(`decimator without ${key}`, d);
    if (/decimator_(rate|bit)|input_mix|distortions_gain/.test(key)) { const e = Uint8Array.from(d); P.set(e, /rate|gain/.test(key) ? 'fx1.input_param1' : 'fx1.input_param2', 0.5); one(`decimator, old parameter instead of ${key}`, e); }
  }
  // older-firmware forms: the old field instead of the new one
  for (const [nw, old] of [['modulator1.input_lfo_rate', 'modulator1.input_lfo_rate_old'], ['modulator2.input_random_rate', 'modulator2.input_random_rate_old'],
    ['fx3.input_delay_left_time', 'fx3.input_delay_left_time_old'], ['fx3.input_ping_pong_time', 'fx3.input_ping_pong_time_old'], ['fx3.input_delay_damp', 'fx3.input_damp'],
    ['sequencer.input_divisions', 'sequencer.input_divisions_old'], ['sequencer.step_count', 'sequencer.input_step_count'], ['settings.input_ffm', 'fx1.input_ffm']]) {
    const d = Uint8Array.from(base); d[P.FIELDS.get(nw).present] = 0; P.set(d, old, 0.5); one(`${old} instead of ${nw}`, d);
  }
  writeFileSync(process.argv[2].replace(/\.json$/, '_ablate.json'), JSON.stringify({ cases: ablate }));
  console.log(`ablation: ${ablate.length} presets, ${ablate.filter((c) => c.expectImport).length} the editor expects taken`);
}
