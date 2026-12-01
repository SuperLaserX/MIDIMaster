// Stage 6 live plans for the EX5 editor's pacing (def.gapAfter) and large drum kits, run with
// `python -I tools/yamaha/ex5live.py seq PLAN.json RESULT.json` (the editor's own messages and gaps), and their analysis.
//
//   node tools/yamaha/ex5_pace_plan.mjs kits BACKUP_DIR PLAN.json [--bigDrum ms] [--element ms] [--only name] [--tag t]
//       each factory kit (or --only voice-pre2-123.syx) as drumObj.sendAll sends it (the whole voice, then keys 62 on
//       as element bulks), after a normal voice in the edit buffer (Int1 001 "Grusin Split": other leftovers)
//   node tools/yamaha/ex5_pace_plan.mjs analyse PLAN.json RESULT.json
//       compares each read-back with what was sent: every drum parameter the EX5 uses (the editor's drum parameters
//       that are not read only, not "Other bits" and not hidden for the key's settings) and the raw bytes
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { readParam } from '../../js/core/model/memmap.js';
import { parseExBulk, unpack7, exBulk, pack7, EX_ID } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { drumFromBulk, drumToBulk, KEY_COUNT } from '../../js/devices/defs/yamaha-ex-drum.js';
import def, { drumObj, drumParams, PACE } from '../../js/devices/defs/yamaha-ex5.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args.splice(i, 2)[1] : d; };
const ctx = { deviceId: 0, channel: 0, data: {} };
const read = (f) => Array.from(readFileSync(f));
const voiceOf = (m) => unpack7(parseExBulk(m).raw);
/** a bank voice bulk (5b 00 nn) re-addressed to the voice edit buffer (40 00 00) */
const toEditBuffer = (m) => exBulk(0, EX_ID, [0x40, 0, 0], Array.from(parseExBulk(m).raw));

const mode = args[0];
for (const k of Object.keys(PACE)) { const v = opt(k, null); if (v !== null) PACE[k] = Number(v); }
const tag = opt('tag', '');
const only = opt('only', null);

if (mode === 'kits') {
  const [, dir, out] = args;
  const grusin = toEditBuffer(read(`${dir}/voice-int1-001.syx`));
  const kits = readdirSync(dir).filter((f) => f.startsWith('voice-') && (!only || f === only)).filter((f) => (voiceOf(read(`${dir}/${f}`))[59] & 7) === 6);
  const steps = kits.map((f) => {
    const d = drumFromBulk(voiceOf(read(`${dir}/${f}`)));
    const msgs = [grusin, ...drumObj.sendAll.build(d, ctx)];
    return { label: `${f}${tag}`, kit: f, msgs, gaps: msgs.map((m) => Math.round(def.gapAfter(m, ctx))), wait: 0.2, expect: Array.from(drumToBulk(d)) };
  });
  writeFileSync(out, JSON.stringify(steps));
  console.log(steps.length, 'steps;', steps.map((s) => `${s.kit}: ${s.msgs.length - 1} messages, ${(s.gaps.slice(1).reduce((a, b) => a + b + 40, 0) / 1000).toFixed(1)} s`).join('; '));
} else if (mode === 'store') {
  // store tests on Internal 1 voice 128 only (bank select LSB 2, program 127) through the EX5's own STORE (panelStore):
  //   --what normal  Int1 128's own voice renamed "EX5 STORE1" (checks the remote key sequence lands on Int1 128)
  //          drum2   the two-key kit made from Pop Kit (re/ex5/live/drum_baseline_eb.syx) renamed "EX5 DRUM2"
  //          fx      FX Kit (Int2 127, 105 keys: whole voice + element bulks) renamed "EX5 DRUMFX"
  //          restore Int1 128's backup voice ("Wurli Amp") stored back the same way
  //   then Int1 128 (53 00 7F) and the edit buffer are read; `expect` is the voice data sent
  const [, dir, out] = args;
  const what = opt('what', 'normal');
  const { panelStore, voiceObj } = await import('../../js/devices/defs/yamaha-ex5.js');
  const { voiceFromBulk, setVoiceName } = await import('../../js/devices/defs/yamaha-ex-voice.js');
  const steps = [];
  const push = (label, d, drum) => {
    const vm = drum ? drumObj.sendAll.build(d, ctx) : [voiceObj.sendAll.build(d, ctx)];
    const msgs = panelStore(ctx, 2, 127, vm);
    const expect = Array.from(drum ? drumToBulk(d) : voiceOf(vm[0]));
    steps.push({ label: `${label}${tag}`, msgs, gaps: msgs.map((m) => Math.round(def.gapAfter(m, ctx))), wait: 0.5, read: [0x53, 0, 0x7f], tries: 4, identity: true, expect });
  };
  const own = voiceFromBulk(voiceOf(read(`${dir}/voice-int1-128.syx`)));
  if (what === 'normal') push('store normal EX5 STORE1', setVoiceName(Uint8Array.from(own), 'EX5 STORE1'), false);
  if (what === 'restore') push('store restore Wurli Amp', own, false);
  if (what === 'drum2') push('store drum2 EX5 DRUM2', setVoiceName(drumFromBulk(voiceOf(read('re/ex5/live/drum_baseline_eb.syx'))), 'EX5 DRUM2'), true);
  if (what === 'fx') push('store fx EX5 DRUMFX', setVoiceName(drumFromBulk(voiceOf(read(`${dir}/voice-int2-127.syx`))), 'EX5 DRUMFX'), true);
  writeFileSync(out, JSON.stringify(steps));
  console.log(steps.map((s) => `${s.label}: ${s.msgs.length} messages, ${(s.gaps.reduce((a, b) => a + b + 40, 0) / 1000).toFixed(1)} s`).join('\n'));
} else if (mode === 'compare') {
  // compare: each read-back with `expect` raw (a normal voice: the edit flags of bytes 11 / 12 shown apart)
  const [, planFile, resFile] = args;
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const res = JSON.parse(readFileSync(resFile, 'utf8'));
  for (const s of plan) {
    const r = res[s.label];
    if (!r) continue;
    if (!r.data) { console.log(s.label, 'NO REPLY', JSON.stringify(r)); continue; }
    const diff = [];
    for (let i = 0; i < Math.max(s.expect.length, r.data.length); i++) if (s.expect[i] !== r.data[i] && !(i >= s.expect.length && !r.data[i])) diff.push(`${i}:${s.expect[i]}->${r.data[i]}`);
    console.log(`${s.label}: sent in ${r.sent} s, read in ${r.read} s, ${r.data.length} bytes, identity ${r.identity ? 'answered' : 'NO ANSWER'}; bytes different: ${diff.length}${diff.length ? ` (${diff.slice(0, 16).join(' ')})` : ''}`);
  }
} else if (mode === 'analyse') {
  const [, planFile, resFile] = args;
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const res = JSON.parse(readFileSync(resFile, 'utf8'));
  for (const s of plan) {
    const r = res[s.label];
    if (!r) continue;
    if (!r.data) { console.log(s.label, 'NO REPLY'); continue; }
    const exp = Uint8Array.from(s.expect);
    const got = Uint8Array.from(r.data);
    const de = drumFromBulk(exp), dg = drumFromBulk(got);
    const n = exp[KEY_COUNT];
    const used = [], unused = [];
    for (const p of drumParams) {
      if (p.virtual) continue;
      const k = p.section === 'common' ? -1 : Number(p.section.slice(1)) - 1;
      if (k >= n) continue;
      const dyn = p.dynamic?.(de) || {};
      const a = readParam(de, p), b = readParam(dg, p);
      if (a === b) continue;
      const entry = `${p.section} ${p.label} ${a}->${b}`;
      if (p.readOnly || p.group === 'Other bits' || dyn.hidden) unused.push(entry); else used.push(entry);
    }
    const raw = [];
    for (let i = 0; i < Math.max(exp.length, got.length); i++) if (exp[i] !== got[i] && !(i >= exp.length && !got[i])) raw.push(i < 236 ? `c${i}` : `k${Math.floor((i - 236) / 132) + 1}.${(i - 236) % 132}`);
    console.log(`${s.label}: ${n} keys, sent in ${r.sent} s; used values different: ${used.length}${used.length ? ` (${used.slice(0, 8).join('; ')})` : ''}; unused bytes different: ${unused.length}${unused.length ? ` (${unused.slice(0, 4).join('; ')})` : ''}; raw bytes different: ${raw.length}${raw.length ? ` (${raw.slice(0, 12).join(' ')})` : ''}`);
  }
} else {
  console.log('usage: see the header');
}
