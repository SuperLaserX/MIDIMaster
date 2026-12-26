// Deckard's Dream: the editor's messages and texts against the unit's own OS 2.3.0 and 1.5.0, run in tools/blackcorp/dd_emu.py.
// Skips without the update files or the emulator (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def, { tuneKey } from '../js/devices/defs/black-corporation-deckards-dream.js';
import * as X from '../js/devices/defs/black-corporation-dd-codec.js';
import * as P from '../js/devices/defs/black-corporation-dd-params.js';
import { tuningInit, tuningFrame, decodeTuning, tuningName, setKeyPitch, setTuningName } from '../js/devices/defs/oberheim-ob6-tuning.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const DIR = 'z:/firmwares/Black Corporation/Deckard\'s Dream';
const CHECK = 'tools/blackcorp/dd_check.py';
const UNITS = [[X.MK2, '2.3.0'], [X.MK1, '1.5.0']];
const ok = fs.existsSync(CHECK) && UNITS.every(([, v]) => fs.existsSync(`${DIR}/dd${v}.bin`)) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const program = def.objects.find((o) => o.key === 'program');
const ctx = { channel: 0 };
const by = new Map(P.PARAMS.map((p) => [p.key, p]));
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9.+-]/g, '');

/** The cases through one of the units; the editor in that unit's form meanwhile. */
function through([model, version], make) {
  X.unit.model = model;
  try {
    const { cases, check } = make(model);
    const r = spawnSync('python', ['-I', CHECK, `${DIR}/dd${version}.bin`], { input: JSON.stringify(cases.map((c) => c.map((x) => (x instanceof Uint8Array ? Array.from(x) : x)))), maxBuffer: 1 << 28, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr?.slice(-1500));
    check(JSON.parse(r.stdout));
  } finally { X.unit.model = X.MK2; }
}
const random = rng(48);
const anyProgram = () => Uint8Array.from({ length: X.PROGRAM }, () => Math.floor(random() * 256));

for (const u of UNITS) {
  test(`OS ${u[1]}: programs stored and read, recalled, the version, microtuning; the MIDI socket drops SysEx`, opt, () => through(u, (model) => {
    const a = anyProgram(); const b = P.PARAMS.reduce((d, p) => { const q = seen(p, d); writeParam(d, q, q.options ? q.options.at(-1)[0] : q.max); return d; }, X.initProgram());
    const t = setTuningName(tuningInit(), 'Mine'); for (let k = 0; k < 120; k++) setKeyPitch(t, k, 700 * k + 5000);
    const cases = [
      ['store', X.store(model, 8, 127, a), 8, 127], ['ask', X.M.request(model, 8, 127)], ['store', X.store(model, 0, 0, b), 0, 0], ['ask', X.M.hello(model)], ['ask', X.M.hello(3 - model)],
      ['ask', X.M.tuningState(model)], ['play', a, tuningFrame(t)], ['ask', X.M.tuningName(model, 4)], ['din', X.store(model, 3, 3, a)],
      ['recall', a, 5, 77, ...program.slots.recall(5, 77, ctx)], ['save', tuningFrame(t), X.M.tuningSave(model, 'Mine')],
      ['save', tuningFrame(t), tuneKey(60, 1000000), tuneKey(119, 5), tuneKey(120, 5), X.M.tuningSave(model, 'Mine')],
    ];
    return { cases, check(r) {
      assert.deepEqual(r[0], { waiting: true, bytes: Array.from(a) }); assert.deepEqual(X.programIn(r[1][0]), { model, bank: 8, number: 127, data: a });
      assert.deepEqual(r[2].bytes, Array.from(b));
      assert.deepEqual(X.parse(r[3][0]), { model, command: 0x15, data: model === X.MK2 ? [2, 3, 0] : [1, 5, 0] }); assert.deepEqual(r[4], [], 'the other form is ignored');
      assert.deepEqual(X.parse(r[5][0]).data, [0]); assert.equal(X.parse(r[7][0]).command, 0x33); assert.equal(X.parse(r[7][0]).data[0], 4);
      assert.equal(r[8].waiting, false); assert.deepEqual(r[8].replies, []);
      assert.equal(r[9].bank, 5); for (let i = 0; i < 67; i++) assert.equal(r[9].values[i], a[i], `value ${i}`);
      assert.ok(r[10][0].some((x) => x.trim() === 'Mine')); const back = decodeTuning(r[10][2]).data; // saved by the unit, and read again: keys 0 to 119
      assert.equal(tuningName(back), 'Mine'); assert.deepEqual(Array.from(back.subarray(17, 17 + 360)), Array.from(t.subarray(17, 17 + 360)));
      const one = Uint8Array.from(t); setKeyPitch(one, 60, 1000000); setKeyPitch(one, 119, 5); // single keys: only they change, key 120 is ignored
      assert.deepEqual(Array.from(decodeTuning(r[11][2]).data.subarray(17, 17 + 360)), Array.from(one.subarray(17, 17 + 360)));
    } };
  }));

  test(`OS ${u[1]}: every slider and switch, changed and sent, holds the editor's value in the unit`, opt, () => through(u, (model) => {
    const cases = []; const want = [];
    for (const p of P.PARAMS.filter((x) => x.place < X.SLIDERS)) {
      const from = X.initProgram(); from.fill(128, 0, 67);
      for (const v of p.options ? p.options.map((o) => o[0]) : [0, 37, 127]) {
        const d = Uint8Array.from(from); if (!p.options && readParam(d, p) === v) continue;
        writeParam(d, p, v); cases.push(['play', from, ...list(program.sendParam(p, v, d, ctx))]); want.push([p, v, d]);
      }
    }
    for (let k = 0; k < 4; k++) { const d = anyProgram(); X.setGlide(d, k % 3); cases.push(['play', X.initProgram(), ...X.allControllers(d, model, 0)]); want.push([null, k, d]); }
    return { cases, check(r) {
      r.forEach((got, n) => {
        const [p, v, d] = want[n]; const e = Uint8Array.from(d); for (let i = 0; i < X.SLIDERS; i++) e[i] = got[i];
        if (p) { assert.equal(readParam(e, p), v, `${p.key} ${v}`); for (let i = 0; i < 67; i++) if (i !== p.place) assert.equal(got[i], d[i], `${p.key} ${v} moved ${i}`); } else for (const q of P.PARAMS) if (q.place < X.SLIDERS) assert.equal(readParam(e, q), readParam(d, q), `all ${v}: ${q.key}`);
      });
    } };
  }));

  test(`OS ${u[1]}: the settings' texts are the unit's`, opt, () => through(u, (model) => {
    const cases = []; const progs = [];
    for (let k = 0; k < 31; k++) { const d = X.initProgram(); for (const p of P.PARAMS.filter((x) => x.section === 'settings')) { const q = seen(p, d); const n = q.options ? q.options.length : q.max - q.min + 1; writeParam(d, q, q.options ? q.options[k % n][0] : q.min + Math.round(((k % 31) * (n - 1)) / 30)); } progs.push(d); cases.push(['settings', d]); }
    // the voice mode and the sustain mode as controllers
    for (const [m, w] of [[0, 1], [1, 0]]) { const d = X.initProgram(); d[X.SETTINGS_AT] = 1 - m; d[X.SETTINGS_AT + 12] = 1 - w; const to = Uint8Array.from(d); to[X.SETTINGS_AT] = m; to[X.SETTINGS_AT + 12] = w; progs.push(to); cases.push(['settings', d, ...['mode', 'playback'].flatMap((k) => list(program.sendParam(by.get(k), readParam(to, by.get(k)), to, ctx)))]); }
    const wheel = { 'LFO depth, VCO': 'lfodepth-vco', 'LFO depth, VCF': 'lfodepth-vcf', 'LFO depth, VCA': 'lfodepth-vca', 'PWM speed I': 'pwmspeed1', 'PWM speed II': 'pwmspeed2', 'PWM speed I+II': 'pwmspeed1+2', 'Feet I': 'feet1', 'Feet II': 'feet2', 'Feet I+II': 'feet1+2', 'Noise I': 'noise1', 'Noise II': 'noise2' };
    return { cases, check(r) {
      r.forEach((page, k) => {
        const d = progs[k]; const text = (key) => { const p = seen(by.get(key), d); return formatParam(p, readParam(d, p)); };
        const row = (state, label) => plain(Object.entries(page[state]).find(([x]) => plain(x) === plain(label))?.[1]);
        const eq = (key, unitText, t = text(key)) => assert.equal(plain(t), plain(unitText), `${key} (${k})`);
        eq('mode', row(9, 'mode')); eq('detune', row(9, 'detune')); eq('volume', row(4, 'PRESET VOLUME')); eq('bendRange', row(14, 'pitchbend range'), text('bendRange').replace(/ semitones?/, ''));
        for (const [key, l] of [['pwmMax', 'PWM max'], ['pwmMin', 'PWM min'], ['lfoMax', 'LFO max'], ['lfoMin', 'LFO min'], ['attackMax', 'attack time'], ['decayMax', 'dec/rel time']]) eq(key, row(31, l));
        for (const [key, state] of [['monoMode', 41], ['retrigger', 42], ['priority', 43], ['playback', 45], ['lfoDepth', 52], ['wheel', 53], ['wheelPolarity', 54]]) {
          const got = page[state].map(plain).join('|'); const t = plain(wheel[text(key)] ?? text(key)); const forms = key === 'priority' && t === 'none' ? ['none', 'no'] : [t];
          assert.ok(forms.includes(got), `${key} (${k}): ${got} not ${t}`);
        }
      });
    } };
  }));

  test(`OS ${u[1]}: times and speeds are its own tables'`, opt, () => through(u, () => {
    const cases = [['table', 'attack'], ['table', 'decay'], ['table', 'rate'], ['table', 'glide']];
    const times = [];
    for (const key of ['l1.fa', 'l1.fd', 'l1.fr', 'l1.a', 'l1.d', 'l2.fa', 'l2.fd', 'l2.a', 'l2.d']) for (const v of [31, 90]) {
      const p = by.get(key); const d = X.initProgram(); writeParam(d, p, v); const ms = /a$/.test(key) ? X.attackMs(2 * v, 20) : X.decayMs(2 * v, 15);
      cases.push(['ticks', d, ms]); times.push(`${key} ${v}`);
    }
    return { cases, check(r) {
      r[0].forEach((x, v) => assert.ok(Math.abs(X.attackMs(v, 1.000045) / x - 1) < 0.001)); r[1].forEach((x, v) => assert.ok(Math.abs(X.decayMs(v, 15.00067) / x - 1) < 0.001));
      r[2].forEach((x, v) => assert.ok(Math.abs(X.rateHz(v, 0, 509.6) / x - 1) < 0.002)); r[3].forEach((x, v) => assert.ok(Math.abs(X.glideMs(v) / x - 1) < 0.001));
      times.forEach((t, k) => assert.ok(r[4 + k], t));
    } };
  }));
}

test('OS 2.3.0: the pitch texts are what the unit adds to a note', opt, () => through(UNITS[0], () => {
  const cases = []; const all = [];
  for (let v = 0; v <= 127; v += 3) { const d = X.initProgram(); d[77] = d[78] = d[79] = 2 * v; d[48] = d[49] = 2 * v; cases.push(['pitch', d]); all.push(d); }
  return { cases, check(r) {
    const feet = [...new Set(r.map((x) => x.feet[0]))].length; assert.equal(feet, 6);
    const names = new Map();
    r.forEach((x, k) => {
      const d = all[k];
      assert.ok(Math.abs(x.coarse - X.coarse(d[77])) < 0.001 && Math.abs(x.fine - X.fine(d[78])) < 0.001 && Math.abs(x.detune - X.detune(d[79])) < 0.001, `${d[77]}`);
      const p = by.get('l1.feet'); const t = formatParam(p, readParam(d, p)); assert.equal(names.get(x.feet[0]) ?? t, t); names.set(x.feet[0], t);
    });
  } };
}));
