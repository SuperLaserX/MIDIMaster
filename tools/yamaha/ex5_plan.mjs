// Live-check plan for the EX5 editor (tools/yamaha/ex5live.py check PLAN.json): each step is the messages the
// editor sends and the voice bulk data (unpacked) the edit buffer should then hold.
// usage: node tools/yamaha/ex5_plan.mjs BACKUP_DIR OUT.json
import { readFileSync, writeFileSync } from 'node:fs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import { parseExBulk, unpack7 } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { voiceFromBulk, voiceToBulk } from '../../js/devices/defs/yamaha-ex-voice.js';
import { voiceObj, paramMsg } from '../../js/devices/defs/yamaha-ex5.js';

const [dir, out] = process.argv.slice(2);
const ctx = { deviceId: 0, channel: 0, data: {} };
const load = (f) => voiceFromBulk(unpack7(parseExBulk(Array.from(readFileSync(`${dir}/${f}`))).raw));
const steps = [];
const voiceStep = (label, d) => steps.push({ label, msgs: voiceObj.toSyx(d, ctx), expect: Array.from(voiceToBulk(d)) });

// 1. whole voices, as the editor sends them (Send to edit buffer)
for (const f of ['voice-int1-001.syx', 'voice-int1-002.syx', 'voice-int1-067.syx', 'voice-int2-117.syx', 'voice-pre1-081.syx']) voiceStep(`voice ${f}`, load(f));

// 2. parameter changes on a 4-element voice: every 7th parameter at its maximum, then its minimum (all elements)
const base = load('voice-int1-001.syx');
base[756] &= 0x7f; // a stray bit in Int1 001 (element 4 byte 124, range 00-77h) the unit clears on receipt
let n = 0;
for (const p of voiceObj.params) {
  if (p.readOnly || p.whole || !p.pc || n++ % 7) continue;
  const { min: lo, max: hi } = paramRange(p);
  for (const v of [hi, lo]) {
    const d = Uint8Array.from(base);
    writeParam(d, p, v);
    steps.push({ label: `${p.key} = ${v}`, before: voiceObj.toSyx(base, ctx), msgs: [paramMsg(p, readParam(d, p), ctx)], expect: Array.from(voiceToBulk(d)), param: p.key, own: Array.from({ length: p.size || 1 }, (_, i) => p.offset + i) });
  }
}
// 3. element numbering on a voice with element 1 off (Int2 117 "Organ XYZ": elements 2-4): element 2's volume
const org = load('voice-int2-117.syx');
const p2 = voiceObj.params.find((p) => p.key === 'e2_5_02');
const d2 = Uint8Array.from(org);
writeParam(d2, p2, 11);
steps.push({ label: 'Organ XYZ: element 2 volume = 11 (60 01 02)', before: voiceObj.toSyx(org, ctx), msgs: [paramMsg(p2, 11, ctx)], expect: Array.from(voiceToBulk(d2)) });
writeFileSync(out, JSON.stringify(steps));
console.log(steps.length, 'steps');
