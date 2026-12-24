// The blackbox editor against the unit's own OS 3.1.9 in the emulator (tools/1010music/check_blackbox.py): every setting at its limits and
// between, every list entry, modulations, slices, zones, sections, events and the settings file go through its loader and writer and come back
// byte for byte; the values' texts are those of its own number control. Needs re/ and python with unicorn; about half a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as F from '../js/devices/defs/1010music-blackbox-files.js';
import * as P from '../js/devices/defs/1010music-blackbox-params.js';
import { CELLS } from '../js/devices/defs/1010music-blackbox-data.js';
import { demoPreset } from '../js/devices/defs/1010music-blackbox.js';
import { SEQ_SETTINGS, setStepMode, stepTicks } from '../js/devices/defs/1010music-blackbox-seq.js';

const TOOL = 'tools/1010music/check_blackbox.py', IMAGE = 're/1010music/fw/blackbox-3.1.9/BLACKBOX.bin', WORK = 're/1010music/w/emu';
/** The values to send of a setting: every entry of a list, a number's limits and seven between. */
const values = (type, name) => { const s = P.shape(type, name); return s.options ? s.options.map(([v]) => v) : [0, 8, 1, 2, 3, 4, 5, 6, 7].map((i) => s.min + Math.floor((Math.min(s.max, 0x7fffffff) - s.min) * i / 8)); };
const RUNS = 9; // 9 presets of 16 pads: more places than the longest list has entries

function preset(run) {
  const d = F.newPreset('Run'), seen = (l, k) => l[k % l.length]; let k = 0;
  for (let p = 0; p < F.PADS; p++) {
    const at = run * F.PADS + p; if (run || p % 2) F.setFile(d, p, `\\Demo\\Sound ${at} & <x>.wav`);
    const type = F.isSample(d, p) ? 'sample' : 'samtempl';
    for (const [name] of CELLS[type]) F.put(d, 'pad', p, name, seen(values(type, name), at));
    if (type !== 'sample') continue;
    const dests = P.destsFor(d, 'pad', p);
    for (let m = 0; m < F.MODS; m++, k++) if (dests.length > m % 4) F.writeMod(d, 'pad', p, m, { src: ['velocity', 'lfo1', 'pitchbend', 'modwheel', 'midivol', 'midipan', 'midicc'][k % 7], dest: dests[(run * 4 + m % 4) % dests.length], slot: Math.floor(m / 4), chan: k % 16, cc: k % 120, amount: [-1000, 1000, 0, 1, -333][k % 5] });
    for (let m = 0; m < F.MODS; m++) { const x = F.readMod(d, 'pad', p, m); if (x && x.src !== 'midicc') F.writeMod(d, 'pad', p, m, { ...x, chan: 0, cc: 0 }); }
    F.setSlices(d, p, Array.from({ length: [0, 1, 128][at % 3] }, (_, i) => i * 1000));
  }
  for (let q = 0; q < F.SEQS * F.LAYERS; q++) for (const name of SEQ_SETTINGS) F.put(d, 'seq', q, name, name === 'activeseqlayer' ? q % 4 : seen(values('noteseq', name), run * 64 + q));
  for (const type of ['song', 'delay', 'reverb', 'eq']) CELLS[type].forEach(([name], i) => F.put(d, type, 0, name, seen(values(type, name), run + (P.shape(type, name).options ? 0 : i))));
  for (let s = 0; s < F.SECTIONS; s++) { F.put(d, 'section', s, 'sectionrepeats', seen(values('section', 'sectionrepeats'), run + s)); if (s % 3) F.setSectionName(d, s, `Section ${s}`.padEnd(31, 'x').slice(0, s % 2 ? 31 : 9)); for (let n = 0; n < 32; n++) F.setItem(d, s, n, (run + s + n) % (n < 16 ? 6 : 3)); }
  for (let z = 0; z < 12; z++) { const i = run === 1 && z === 11 ? F.ZONES - 1 : z; F.setZoneOn(d, i, true); F.setZoneFile(d, i, `.\\zone ${z}.wav`); for (const [name] of CELLS.asset) F.put(d, 'zone', i, name, seen(values('asset', name), run * 12 + z)); F.put(d, 'zone', i, 'asssrcrow', z % 4); F.put(d, 'zone', i, 'asssrccol', run % 4); }
  const note = (i, o = {}) => ({ at: i * 480 + run, note: 1 + (i % 127), len: 1 + i * 7, vel: 1 + (i % 127), chan: 0x100, cond: i % 100, ...o });
  let x = F.withEvents(d, 0, Array.from({ length: run ? 40 : F.EVENTS }, (_, i) => note(i)));
  x = F.withEvents(x, 5, Array.from({ length: 16 }, (_, i) => note(i, { note: 0, chan: 0x100 | i })));
  return x;
}

test('Blackbox editor: files and texts as the unit\'s own OS', { skip: !existsSync(IMAGE) || !existsSync(TOOL) }, () => {
  rmSync(WORK, { recursive: true, force: true }); mkdirSync(WORK, { recursive: true });
  const files = {}; Array.from({ length: RUNS }, (_, r) => { files[`p${r}`] = [F.writePreset(preset(r)), 'xml']; }); files.p9 = [F.writePreset(demoPreset()), 'xml'];
  for (let r = 0; r < 18; r++) { const d = F.newSettings(); for (const [n] of CELLS.settings) { const l = values('settings', n); F.putSetting(d, n, l[r % l.length]); } files[`s${String(r).padStart(2, '0')}`] = [F.writeSettings(d), 'tml']; }
  for (const [n, [b, ext]] of Object.entries(files)) writeFileSync(`${WORK}/${n}.${ext}`, b);
  // Step Mode turned over: every step length both ways; the unit's own switch says where the notes go, and so how long a step is
  const turned = {};
  for (const on of [0, 1]) {
    let d = F.newPreset('Steps');
    for (let q = 0; q < F.SEQS * F.LAYERS; q++) {
      F.put(d, 'seq', q, 'notesteplen', q % 15); F.put(d, 'seq', q, 'seqstepmode', q % F.LAYERS ? 1 : on); // the other layers' own setting does not count
      const one = q % F.LAYERS ? 0 : 1; // a chord, a late note, notes between steps, lengths of 0, part of a step and several
      d = F.withEvents(d, q, [[0, 960], [0, 1], [960, 2880], [2000, 479], [2879, 480], [3333, 5000], [9600, 0], [q * 777, 10 + q * 311]].sort((a, b) => a[0] - b[0]).map(([at, len], i) => ({ at, len, note: one ? 0 : 40 + i, vel: 100, chan: 0x100 | i, cond: 0 })));
    }
    let t = F.readPreset(F.writePreset(d)); writeFileSync(`${WORK}/m${on}.xml`, F.writePreset(t));
    for (let s = 0; s < F.SEQS; s++) t = setStepMode(t, s, !on);
    turned[`m${on}`] = t;
  }
  const texts = [], done = new Set();
  for (const l of Object.values(CELLS)) for (const [, , kind, , lo, hi] of l) if ([7, 8, 9, 10, 12].includes(kind) && hi !== undefined && !done.has(`${kind}/${lo}/${hi}`)) {
    done.add(`${kind}/${lo}/${hi}`); for (let i = 0; i <= 40; i++) texts.push([kind, lo, hi, lo + Math.floor((hi - lo) * i / 40)]); for (const v of [1, -1, 49, 99, 101, -99, 999, -12345]) if (v >= lo && v <= hi) texts.push([kind, lo, hi, v]);
  }
  writeFileSync(`${WORK}/texts.json`, JSON.stringify(texts));
  const r = spawnSync('python', [TOOL, IMAGE, WORK], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }); assert.equal(r.status, 0, r.stderr.slice(-600));
  const bad = [];
  for (const [n, [b]] of Object.entries(files)) {
    const a = Buffer.from(b).toString().split('\n'), u = readFileSync(`${WORK}/${n}.out`).toString().split('\n');
    if (a.join('\n') !== u.join('\n')) { const i = a.findIndex((x, k) => x !== u[k]); bad.push(`${n} line ${i}: ${a[i]?.trim().slice(0, 300)} | ${u[i]?.trim().slice(0, 300)}`); }
  }
  assert.deepEqual(bad, []);
  for (const [n, t] of Object.entries(turned)) {
    const u = F.readPreset(readFileSync(`${WORK}/${n}.out`));
    for (let q = 0; q < F.SEQS * F.LAYERS; q++) assert.deepEqual(F.events(t, q), F.events(u, q), `${n} sequence ${q}`);
    assert.equal(Buffer.from(F.writePreset(t)).toString(), readFileSync(`${WORK}/${n}.out`).toString());
    if (n === 'm1') for (let q = 0; q < F.SEQS * F.LAYERS; q++) assert.equal(stepTicks(t, q), F.events(u, q).find((e) => e.at)?.at, `a step of sequence ${q}`); // the note of step 1
  }
  const said = JSON.parse(readFileSync(`${WORK}/texts.out`, 'utf8')), off = texts.map(([k, lo, hi, v], i) => [k, lo, hi, v, P.show(k, v), said[i]]).filter((x) => x[4] !== x[5]);
  assert.deepEqual(off.slice(0, 12), []);
  for (const t of [...new Set([...P.settingParams(), ...P.presetParams()].filter((p) => p.parse && !/^(p\d+|[dr]?m\d+)\./.test(p.key)))]) for (const v of [t.min, t.max]) assert.equal(t.format(t.parse(t.format(v))), t.format(v), t.key);
});
