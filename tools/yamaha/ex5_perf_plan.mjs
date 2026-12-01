// Live-check plan for the EX5 performance editor (tools/yamaha/ex5live.py check PLAN.json, the EX5 in Performance
// mode): each step is what the editor sends and the data one block of the performance edit buffer (common 10 00 00 or
// part 3p 00 00, unpacked) should then hold.
// usage: node tools/yamaha/ex5_perf_plan.mjs BACKUP_DIR OUT.json
//   1. whole performances as the editor sends them (Send to edit buffer: 17 bulks), every block read back;
//   2. on performance 1: every 4th parameter of the common block and of parts 1, 9 and 16 at its maximum and its
//      minimum (parameter changes 10 am al / 3p am al), the block sent first;
//   3. the MIDI channels page's columns on parts 2, 7, 12 and 16; a rename (12 parameter changes).
import { readFileSync, writeFileSync } from 'node:fs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import { parseExBulk, unpack7, exParam, exBulk, pack7, EX_ID } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { PERF_SIZE, PERF_COMMON_SIZE, PART_SIZE, PARTS, partBase } from '../../js/devices/defs/yamaha-ex-perf.js';
import { perfObj, perfParams } from '../../js/devices/defs/yamaha-ex5.js';

const [dir, out] = process.argv.slice(2);
const ctx = { deviceId: 0, channel: 0, data: {} };
const load = (f) => unpack7(parseExBulk(Array.from(readFileSync(`${dir}/${f}`))).raw).slice(0, PERF_SIZE);
const flat = (m) => (Array.isArray(m[0]) ? m : [m]);
const blocks = [[[0x10, 0, 0], 0, PERF_COMMON_SIZE], ...Array.from({ length: PARTS }, (_, p) => [[0x30 + p, 0, 0], partBase(p), PART_SIZE])];
const blockOf = (off) => blocks.find(([, at, n]) => off >= at && off < at + n);
const blockMsg = ([addr, at, n], d) => exBulk(0, EX_ID, addr, pack7(d.subarray(at, at + n)));
const steps = [];

// 1. whole performances
for (const f of ['perf-001.syx', 'perf-064.syx', 'perf-128.syx']) {
  const d = load(f);
  blocks.forEach((b, k) => steps.push({ label: `${f} block ${b[0].map((x) => x.toString(16)).join(' ')}`, msgs: k ? [] : perfObj.sendAll.build(d, ctx), read: b[0], fixed: true, expect: Array.from(d.subarray(b[1], b[1] + b[2])) }));
}

// 2. parameter changes
const base = load('perf-001.syx');
function paramSteps(list, every) {
  let n = 0;
  for (const p0 of list) {
    if (p0.readOnly || p0.virtual || !p0.pc) continue;
    const dyn = p0.dynamic?.(base) || {};
    if (dyn.hidden) continue;
    if (n++ % every) continue;
    const p = { ...p0, ...dyn };
    const blk = blockOf(p.offset);
    const { min: lo, max: hi } = paramRange(p);
    for (const v of [hi, lo]) {
      const d = Uint8Array.from(base);
      writeParam(d, p, v);
      steps.push({ label: `${p.key} ${p.label} = ${v}`, before: [blockMsg(blk, base)], msgs: flat(perfObj.sendParam(p, readParam(d, p), d, ctx)), read: blk[0], fixed: true,
        expect: Array.from(d.subarray(blk[1], blk[1] + blk[2])), own: Array.from({ length: p.size || 1 }, (_, i) => p.offset + i - blk[1]) });
    }
  }
}
paramSteps(perfParams.filter((p) => p.section === 'common'), 4);
for (const s of ['p0', 'p8', 'p15']) paramSteps(perfParams.filter((p) => p.section === s), 4);

// 3. the MIDI channels page's columns, and a rename
const cols = perfObj.multi.columns.flatMap((c) => c.params);
for (const part of [1, 6, 11, 15]) paramSteps(perfParams.filter((p) => p.section === `p${part}` && cols.includes(p.label)), 1);
{
  const d = Uint8Array.from(base);
  const name = 'EX5 PERFTEST';
  for (let i = 0; i < 12; i++) d[i] = name.charCodeAt(i);
  steps.push({ label: 'rename', before: [blockMsg(blocks[0], base)], msgs: Array.from({ length: 12 }, (_, i) => exParam(0, EX_ID, [0x10, 0, i], d[i], 2)), read: [0x10, 0, 0], fixed: true, expect: Array.from(d.subarray(0, PERF_COMMON_SIZE)) });
}
writeFileSync(out, JSON.stringify(steps));
console.log(steps.length, 'steps');
