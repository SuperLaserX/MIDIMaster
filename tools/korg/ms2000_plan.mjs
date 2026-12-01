// Builds the MS2000 parameter sweep plan from the editor definition: for every program parameter, a few
// values sent as 41 parameter changes onto a baseline program, each with the edit buffer the definition
// expects afterwards (writeParam on the baseline). tools/korg/ms2000live.py plan runs it on the unit;
// `node tools/korg/ms2000_plan.mjs check RESULT.json` lists where the unit differs.
//
//   node tools/korg/ms2000_plan.mjs make BACKUP_DIR OUT.json [REGEX: only the steps whose key + label match]
//   node tools/korg/ms2000_plan.mjs check RESULT.json

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const def = await import(pathToFileURL(path.join(root, 'js/devices/defs/korg-ms2000.js')).href);
const { readParam, writeParam, paramRange } = await import(pathToFileURL(path.join(root, 'js/core/model/memmap.js')).href);

function programsOf(file) {
  const b = fs.readFileSync(file);
  const s = b.indexOf(0xf0);
  const e = b.indexOf(0xf7, s);
  const d = def.unpack(b.subarray(s + 5, e));
  return Array.from({ length: Math.floor(d.length / 254) }, (_, i) => d.slice(i * 254, (i + 1) * 254));
}
const hex = (d) => Buffer.from(d).toString('hex');

function make(dir, out, only) {
  const progs = programsOf(path.join(dir, 'programs.syx'));
  const slot = (s) => 'ABCDEFGH'.indexOf(s[0]) * 16 + Number(s.slice(1)) - 1;
  // baselines: a Single, a Dual and a Vocoder program of the unit
  const bases = { single: progs[slot('A01')], dual: progs[slot('A06')], split: progs[slot('D07')], vocoder: progs[slot('H09')] };
  // A06 with both timbres on Assign Unison (Unison Detune is taken only then), H09 likewise
  bases.unison = Uint8Array.from(bases.dual); bases.unison[39] = (bases.unison[39] & 0x3f) | 0x80; bases.unison[147] = (bases.unison[147] & 0x3f) | 0x80;
  bases.vocUnison = Uint8Array.from(bases.vocoder); bases.vocUnison[39] = (bases.vocUnison[39] & 0x3f) | 0x80;
  const steps = [];
  for (const p0 of def.PROGRAM) {
    const baseKey = p0.vocoder ? 'vocoder' : p0.timbre === 1 ? 'dual' : 'single';
    const base = bases[baseKey];
    const p = p0.dynamic ? { ...p0, ...p0.dynamic(base) } : p0;
    if (p0.key === 'c10' || p0.id === undefined) continue; // Voice Mode: its own steps below; bytes 12-13 have no ID
    const { min, max } = paramRange(p);
    const cur = readParam(base, p);
    const vals = [...new Set([min, max, Math.round((min + max) / 2), cur === min ? min + 1 : min])].filter((v) => v >= min && v <= max && v !== cur);
    for (const v of vals.slice(0, 3)) {
      const d = Uint8Array.from(base);
      if (!p.readOnly) writeParam(d, p, v); // read only: the unit keeps the value (Unison Detune outside Unison)
      steps.push({ base: baseKey, key: p0.key, label: `${p0.section} ${p0.group} ${p0.label}`, id: p0.id, value: v, expect: hex(d) });
    }
  }
  // Unison Detune where it applies
  for (const [bk, key] of [['unison', 't1_2'], ['unison', 't2_2'], ['vocUnison', 'v2']]) {
    const p = def.PROGRAM.find((q) => q.key === key);
    for (const v of [0, 37, 99]) {
      const d = Uint8Array.from(bases[bk]);
      writeParam(d, p, v);
      steps.push({ base: bk, key, label: `${p.section} Voice Unison Detune (Assign Unison)`, id: p.id, value: v, expect: hex(d) });
    }
  }
  // Voice Mode on each baseline: recorded (the layout changes), expectation = only byte 16 bits 4-5
  for (const [bk, base] of Object.entries(bases)) {
    for (const v of [0, 1, 2, 3]) {
      if (((base[16] >> 4) & 3) === v) continue;
      const d = Uint8Array.from(base);
      d[16] = (d[16] & 0xcf) | (v << 4);
      steps.push({ base: bk, key: 'c10', label: 'common Voice Voice Mode', id: 0x010, value: v, expect: hex(d), record: true });
    }
  }
  // timbre 2 parameters on a Single program and vocoder parameters on a synth program: taken or not?
  for (const [bk, keys] of [['single', ['t2_15', 't2_19']], ['single', ['v21', 'v28']], ['vocoder', ['t1_15', 't2_15']]]) {
    for (const key of keys) {
      const p = def.PROGRAM.find((q) => q.key === key);
      steps.push({ base: bk, key, label: `cross ${p.section} ${p.label} on ${bk}`, id: p.id, value: 5, expect: hex(bases[bk]), record: true });
    }
  }
  if (only) steps.splice(0, steps.length, ...steps.filter((x) => new RegExp(only).test(x.key + ' ' + x.label)));
  fs.writeFileSync(out, JSON.stringify({ bases: Object.fromEntries(Object.entries(bases).map(([k, v]) => [k, hex(v)])), steps }, null, 1));
  console.log(`${steps.length} steps -> ${out}`);
}

function check(file) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  let bad = 0;
  const lines = [];
  for (const s of r.steps) {
    const got = s.got ? Buffer.from(s.got, 'hex') : null;
    const exp = Buffer.from(s.expect, 'hex');
    const base = Buffer.from(r.bases[s.base], 'hex');
    const diff = (a, b) => [...a.keys()].filter((i) => a[i] !== b[i]);
    const dGot = got ? diff(base, got).map((i) => `${i}:${base[i]}->${got[i]}`) : ['(no read)'];
    const ok = got && Buffer.compare(got, exp) === 0 && s.reply === 0x23;
    if (!ok || s.record) {
      if (!ok && !s.record) bad++;
      lines.push(`${ok ? 'ok ' : s.record ? 'rec' : 'BAD'} ${s.key} id ${s.id.toString(16)} = ${s.value} reply ${s.reply?.toString(16)} ${s.label}: unit ${dGot.join(' ')}; expected ${diff(base, exp).map((i) => `${i}:${base[i]}->${exp[i]}`).join(' ')}`);
    }
  }
  console.log(lines.join('\n'));
  console.log(`${r.steps.length} steps, ${bad} differ from the definition`);
}

const [cmd, a, b, only] = process.argv.slice(2);
if (cmd === 'make') make(a, b, only);
else if (cmd === 'check') check(a);
else console.log('usage: make BACKUP_DIR OUT.json | check RESULT.json');
