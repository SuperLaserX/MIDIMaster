// Generated presets through the Dreadbox firmwares in their emulators (queue row 61): the Generator page
// (js/devices/generic/generator.js) makes random children, a mix, a mutation, a patch made of alternate parts, morph
// steps (between presets of different modes and types, there and back), a pad move and a four-corner morph; each goes to
// the unit as the page sends it, after the one before.
//
//   node tools/dreadbox/gen_check.mjs nymphes|typhon [--seed=N]
//
// nymphes: the first preset whole (a load frame), then each as the page sends it (its CCs, CC 30 before a depth, when
//   quicker than the whole preset: shorter 'time' at 3125 bytes/s, else the whole preset; counted) on the editor's demo
//   unit (simulate(): the firmware's CC table, matched in the editor), which must then hold the preset byte for byte;
//   every preset the unit holds after a step then goes through the 2.1 firmware (tools/dreadbox/nymphes_check.py: its
//   SysEx receiver, pb_decode, pb_encode): accepted, decoded, encoded back to the editor's bytes.
// typhon: each step as the page sends it (CCs only: the changes after the sound sent before, the dreadbox-typhon.js
//   changeFrom rules) on a model of the unit's CC routing (FUN_0805114c / FUN_080ab9a8: a modulator's three parameter
//   CCs move the sliders of its current mode, CC 83 / 84 FX1's by algorithm, 87-90 FX2's and 93-96 FX3's by type; a
//   CC sets value/127): after each step every value with a CC that the unit shows equals the editor's (the same steps
//   with every change sent as its plain CC are counted too: the sliders they would have moved by mistake); and every
//   generated preset as Store sends it (0B) through the 4.2.1 firmware (tools/dreadbox/typhon_check.py: pb_decode with
//   every value in place, pb_encode the same bytes, the import handler takes it).
// Work files and results: re/nymphes/gen/, re/typhon/gen/.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as G from '../../js/devices/generic/generator.js';
import { readParam } from '../../js/core/model/memmap.js';

const which = process.argv[2] || 'nymphes';
const seed = Number(process.argv.find((a) => a.startsWith('--seed='))?.slice(7) ?? 1);
const root = new URL('../../', import.meta.url);
const path = (rel) => fileURLToPath(new URL(rel, root));
const hex = (b) => Buffer.from(Uint8Array.from(b)).toString('hex');
const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const ctx = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} };
const python = (args) => {
  const r = spawnSync('python', ['-I', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status === null) throw new Error(`python: ${r.error?.message || 'did not run'}`);
  return r;
};

/** The presets the page would make: [[label, data]], from two random presets that differ in `differ` (a mode). */
function presets(obj, differ) {
  const a = obj.init();
  const randoms = Array.from({ length: 16 }, (_, i) => G.child(obj, a, a, 'random', { random: G.rng(seed * 100 + i), ctx }));
  const r1 = randoms[0];
  const r2 = randoms.slice(1).sort((x, y) => differ(r1, y) - differ(r1, x))[0];
  const { parts } = G.genesOf(obj);
  const mix = G.child(obj, r1, r2, 'mix', { random: G.rng(seed + 3), ctx });
  const mutate = G.child(obj, r1, r2, 'mutate', { random: G.rng(seed + 4), spread: 0.1, ctx });
  const morph = (t) => G.child(obj, r1, r2, 'morph', { t, keep: ['name'], ctx });
  const pads = G.padParams(obj);
  return [
    ['random 1', r1], ['random 2', r2], ['mix', mix], ['mutate', mutate],
    ['patch maker', G.patchMaker(obj, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
    ['random 1 again', r1],
    ...[0.1, 0.3, 0.45, 0.55, 0.7, 0.9, 1, 0.6, 0.4, 0.2, 0].map((t) => [`morph ${t}`, morph(t)]),
    ['pad', G.withPad(obj, morph(0.3), [[pads[0].key, 0.8], [pads[Math.floor(pads.length / 2)].key, 0.1]], { ctx })],
    ['morph4', G.morph4(obj, [r1, r2, mix, mutate], 0.3, 0.6, { ctx })],
    ['init', a],
  ];
}

// ------------------------------------------------------------------ the Nymphes
async function nymphes() {
  const N = await import('../../js/devices/defs/dreadbox-nymphes-preset.js');
  const def = (await import('../../js/devices/defs/dreadbox-nymphes.js')).default;
  const obj = def.objects.find((o) => o.generator);
  const voice = obj.params.find((p) => p.key === 'voice_mode');
  const list = presets(obj, (x, y) => (readParam(x, voice) !== readParam(y, voice) ? 1 : 0));
  const unit = def.simulate();
  const ms = (msgs) => msgs.reduce((t, m) => t + (m.length * 1000) / 3125 + (m[0] === 0xf0 ? def.minGap : 0), 0);
  const cases = [];
  const bad = [];
  let sent = null, whole = 0, asCc = 0, ccMsgs = 0;
  for (const [label, d] of list) {
    // the page: the whole preset first; then the changes when quicker (shorter 'time'), else the whole preset
    const changes = sent ? G.changeMessages(obj, sent, d, ctx) : null;
    const frame = asList(obj.sendAll.build(d, ctx));
    const out = changes && ms(changes.flatMap((c) => c.out)) <= ms(frame) ? changes.flatMap((c) => c.out) : frame;
    if (out === frame) whole++; else { asCc++; ccMsgs += out.length; }
    for (const m of out) unit.handle(Uint8Array.from(m));
    const held = unit.state.current;
    const diff = [...d.keys()].filter((i) => held[i] !== d[i]);
    if (diff.length) bad.push(`${label}: the unit holds ${diff.length} other bytes (from ${diff[0]})`);
    cases.push({ name: `${label} (${out === frame ? 'whole' : `${out.length} CCs`})`, payload: hex(N.encodePayload(held)), frame: hex(N.encodeFrame(held, { flag: 0 })), want: {} });
    sent = Uint8Array.from(d);
  }
  fs.mkdirSync(path('re/nymphes/gen/'), { recursive: true });
  fs.writeFileSync(path('re/nymphes/gen/cases.json'), JSON.stringify({ cases }));
  console.log(`Nymphes, seed ${seed}: ${list.length} presets; sent whole ${whole}, as CCs ${asCc} (${ccMsgs} messages); the demo unit holds each: ${bad.length ? 'NO' : 'yes'}`);
  const r = python([path('tools/dreadbox/nymphes_check.py'), path('re/nymphes/nymphes_v2.1.bin'), path('re/nymphes/gen/cases.json'), path('re/nymphes/gen/result.json')]);
  if (r.status) bad.push(`nymphes_check.py: ${r.stderr.trim().split('\n').pop()}`);
  const res = r.status ? [] : JSON.parse(fs.readFileSync(path('re/nymphes/gen/result.json'), 'utf8'));
  for (const x of res) {
    if (!(x.receiver.accepted && x.receiver.payload_equal && x.decode.ok && x.encode.ok && x.encode.equal)) bad.push(`firmware: ${x.name}: ${JSON.stringify({ receiver: x.receiver.accepted, payload: x.receiver.payload_equal, decode: x.decode.ok, encode: x.encode.equal })}`);
  }
  console.log(`firmware 2.1 (emulated): ${res.length} presets through the receiver, pb_decode and pb_encode: ${res.filter((x) => x.receiver.accepted && x.encode.equal).length} accepted and encoded back equal`);
  return bad;
}

// ------------------------------------------------------------------ the Typhon
async function typhon() {
  const T = await import('../../js/devices/defs/dreadbox-typhon-preset.js');
  const mod = await import('../../js/devices/defs/dreadbox-typhon.js');
  const def = mod.default;
  const obj = def.objects.find((o) => o.generator);
  const byKey = new Map(obj.params.map((p) => [p.key, p]));
  const SWITCHES = ['modulator1.mode', 'modulator2.mode', 'modulator3.mode', 'fx1.algorithm', 'fx2.type', 'fx3.type'].map((k) => byKey.get(k));
  const list = presets(obj, (x, y) => SWITCHES.filter((p) => readParam(x, p) !== readParam(y, p)).length);
  // the unit's CC routing: a CC sets the slider of its number the current mode / type shows (value/127), a mode or
  // type CC (its own value order) switches; the inverse of the editor's ccValue for lists and switches
  const withCc = obj.params.filter((p) => p.cc != null);
  const ccValueOf = (p, v) => (p.ccValue ? p.ccValue(v) : v);
  function route(state, [st, cc, val]) {
    if ((st & 0xf0) !== 0xb0) return;
    const cands = withCc.filter((p) => p.cc === cc && !(p.dynamic && p.dynamic(state).hidden));
    if (cands.length > 1) throw new Error(`CC ${cc}: ${cands.length} sliders shown`);
    const p = cands[0];
    if (!p) return; // nothing this CC moves in the current type (FX3 PAR 2 of ping pong)
    if (p.options) { const o = p.options.find(([v]) => ccValueOf(p, v) === val) ?? (p.ccValue && val > 63 ? p.options.find(([v]) => ccValueOf(p, v) === 127) : null); if (o) p.set(state, o[0]); return; }
    p.set(state, val);
  }
  // after a step: every value with a CC the unit shows, as the editor's
  const shownDiff = (state, d) => withCc.filter((p) => !(p.dynamic && p.dynamic(d).hidden) && readParam(state, p) !== readParam(d, p)).map((p) => p.key);
  const bad = [];
  let unit = Uint8Array.from(obj.init()), plain = Uint8Array.from(obj.init()), sent = Uint8Array.from(obj.init());
  let msgs = 0, pauses = 0, worst = 0, wrongPlain = 0;
  const pause = G.generatorOf(obj).pause;
  for (const [label, d] of list) {
    const changes = G.changeMessages(obj, sent, d, ctx, { partial: true });
    const out = changes.flatMap((c) => c.out);
    msgs += out.length;
    worst = Math.max(worst, out.length);
    pauses += out.filter((m) => pause(m)).length;
    for (const m of out) route(unit, m);
    const diff = shownDiff(unit, d);
    if (diff.length) bad.push(`${label}: ${diff.length} shown values differ on the unit (${diff.slice(0, 4).join(', ')})`);
    // the same step with every change as its plain CC (no routing rules): what it would have moved by mistake
    for (const p of obj.params) {
      if (p.readOnly || p.hidden || p.cc == null) continue;
      const x = readParam(d, p);
      if (x !== readParam(sent, p)) route(plain, mod.liveMessages(p, x, d, ctx));
    }
    wrongPlain += shownDiff(plain, d).length;
    plain = Uint8Array.from(unit); // each step from the same unit state
    sent = Uint8Array.from(d);
  }
  console.log(`Typhon, seed ${seed}: ${list.length} steps as the page sends them: ${msgs} CCs (at most ${worst} a step, ${pauses} mode / type changes with their 20 ms pause); the shown values on the unit model equal the editor's after every step: ${bad.length ? 'NO' : 'yes'}; plain CCs would have left ${wrongPlain} shown values wrong`);
  // every preset as Store sends it, through the firmware
  const TAGS = new Map();
  (function walk(fields, prefix, p) {
    for (const [tag, name, type, extra] of fields) {
      const key = prefix + name;
      if (type === 'm') { walk(extra, `${key}.`, [...p, tag]); continue; }
      if (type === 'rf') { for (let k = 0; k < T.MAX_REPEATED; k++) TAGS.set(`${key}[${k}]`, [...p, tag, k]); continue; }
      if (type === 'rm') { for (let k = 0; k < T.MAX_REPEATED; k++) walk(extra, `${key}[${k}].`, [...p, tag, k]); continue; }
      TAGS.set(key, [...p, tag]);
    }
  })(T.PRESET, '', []);
  const repeatedPath = (k) => (TAGS.has(`${k}[0]`) ? TAGS.get(`${k}[0]`).slice(0, -1) : [...TAGS.entries()].find(([key]) => key.startsWith(`${k}[0].`))[1].slice(0, -2));
  const cases = list.map(([label, d]) => {
    const frame = Uint8Array.from(asList(obj.toSyx(d, ctx))[0]);
    const { payload, data } = T.decodeFrame(frame);
    const want = {};
    for (const key of T.FIELDS.keys()) {
      const m = key.match(/^(.*)\[(\d+)\]/);
      if (m && +m[2] >= T.count(data, m[1])) continue;
      if (!T.has(data, key) || [...key.split('.').keys()].slice(1).some((k) => { const mk = key.split('.').slice(0, k).join('.'); return T.MESSAGES.has(mk) && !data[T.MESSAGES.get(mk)]; })) continue;
      want[key] = { path: TAGS.get(key), value: T.get(data, key) };
    }
    const issues = T.importIssues(data);
    if (issues.length) bad.push(`${label}: the editor would not store it (${issues[0]})`);
    return { name: label, expectImport: !issues.length, issues: issues.slice(0, 5), frame: hex(frame), payload: hex(payload), want,
      counts: [...T.REPEATED.keys()].map((k) => ({ path: repeatedPath(k), key: k, n: T.count(data, k) })).filter((c) => c.n) };
  });
  fs.mkdirSync(path('re/typhon/gen/'), { recursive: true });
  fs.writeFileSync(path('re/typhon/gen/cases.json'), JSON.stringify({ cases }));
  const r = python([path('tools/dreadbox/typhon_check.py'), path('re/typhon/typhon1_img.bin'), path('re/typhon/desc1.json'), path('re/typhon/gen/cases.json'), path('re/typhon/gen/result.json')]);
  const res = fs.existsSync(path('re/typhon/gen/result.json')) ? JSON.parse(fs.readFileSync(path('re/typhon/gen/result.json'), 'utf8')).filter((x) => x.name !== 'ablation') : [];
  if (r.status && !res.length) bad.push(`typhon_check.py: ${r.stderr.trim().split('\n').pop()}`);
  let values = 0;
  for (const x of res) {
    values += x.decode.checked || 0;
    if (!(x.decode.ok && !x.decode.wrong_count && x.decode.counts_equal && x.encode.equal && x.import?.ok)) bad.push(`firmware: ${x.name}: ${JSON.stringify({ decode: x.decode.ok, wrong: x.decode.wrong_count, counts: x.decode.counts_equal, encode: x.encode.equal, import: x.import?.verdict })}`);
  }
  console.log(`firmware 4.2.1 (emulated): ${res.length} presets as Store sends them: ${values} values in place, ${res.filter((x) => x.encode.equal).length} encoded back equal, ${res.filter((x) => x.import?.verdict === 'accepted').length} taken by the import handler`);
  return bad;
}

const bad = await ({ nymphes, typhon }[which] || (() => { throw new Error('nymphes or typhon'); }))();
console.log(bad.length ? `FAILED\n${bad.slice(0, 20).join('\n')}` : 'ok');
process.exitCode = bad.length ? 1 : 0;
