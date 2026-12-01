// Live-check plan for the EX5 drum voice editor (tools/yamaha/ex5live.py check PLAN.json --settle 0.6): each step is
// what the editor sends and the voice bulk data (unpacked) the edit buffer should then hold.
// usage: node tools/yamaha/ex5_drum_plan.mjs BACKUP_DIR OUT.json
//   1. whole factory kits as the editor sends them (Pre2 123 Pop Kit, Int2 127 FX Kit);
//   2. on a two-key kit made from Pop Kit (re/ex5/live/drum_baseline_eb.syx): every drum key 2 parameter at its
//      maximum and its minimum (parameter changes 60 01 al / 70 01 al, or the whole voice), the key count, a rename.
import { readFileSync, writeFileSync } from 'node:fs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import { parseExBulk, unpack7, exParam, EX_ID } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { drumFromBulk, drumToBulk } from '../../js/devices/defs/yamaha-ex-drum.js';
import { drumObj, drumParams } from '../../js/devices/defs/yamaha-ex5.js';

const [dir, out] = process.argv.slice(2);
const ctx = { deviceId: 0, channel: 0, data: {} };
const load = (f) => drumFromBulk(unpack7(parseExBulk(Array.from(readFileSync(f))).raw));
const steps = [];
const flat = (m) => (Array.isArray(m[0]) ? m : [m]);
for (const f of ['voice-pre2-123.syx', 'voice-int2-127.syx']) {
  const d = load(`${dir}/${f}`);
  steps.push({ label: `kit ${f}`, msgs: drumObj.toSyx(d, ctx), expect: Array.from(drumToBulk(d)) });
}
const base = load('re/ex5/live/drum_baseline_eb.syx');
for (const p of drumParams) {
  if (p.section !== 'k2' || p.readOnly) continue;
  const dyn = p.dynamic?.(base) || {};
  if (dyn.hidden) continue;
  const q = { ...p, ...dyn };
  const { min: lo, max: hi } = paramRange(q);
  for (const v of [hi, lo]) {
    const d = Uint8Array.from(base);
    writeParam(d, q, v);
    steps.push({ label: `${p.key} ${p.label} = ${v}`, before: drumObj.toSyx(base, ctx), msgs: flat(drumObj.sendParam(q, readParam(d, q), d, ctx)), expect: Array.from(drumToBulk(d)), own: Array.from({ length: q.size || 1 }, (_, i) => q.offset + i) });
  }
}
{ // three keys (Keys = 3: the whole voice)
  const p = drumParams.find((x) => x.key === 'keyCount');
  const d = Uint8Array.from(base);
  writeParam(d, p, 3);
  steps.push({ label: 'Keys = 3', before: drumObj.toSyx(base, ctx), msgs: flat(drumObj.sendParam(p, 3, d, ctx)), expect: Array.from(drumToBulk(d)) });
}
{ // rename (12 parameter changes 40 00 00-0B)
  const d = Uint8Array.from(base);
  const name = 'EX5 DRUMTEST';
  for (let i = 0; i < 12; i++) d[i] = name.charCodeAt(i);
  steps.push({ label: 'rename', before: drumObj.toSyx(base, ctx), msgs: Array.from({ length: 12 }, (_, i) => exParam(0, EX_ID, [0x40, 0, i], d[i], 2)), expect: Array.from(drumToBulk(d)) });
}
writeFileSync(out, JSON.stringify(steps));
console.log(steps.length, 'steps');
