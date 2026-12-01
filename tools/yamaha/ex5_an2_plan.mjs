// Live-check plan for element 2 of an AN-layer voice with two AN elements (its AN view, stage 5): every AN parameter
// of element 2 at its maximum and its minimum (parameter changes 60 01 al / 70 01 al), the voice sent first.
// usage: node tools/yamaha/ex5_an2_plan.mjs BACKUP_DIR VOICE_FILE OUT.json  (then ex5live.py check OUT.json RESULT.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import { parseExBulk, unpack7 } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { voiceFromBulk, voiceToBulk } from '../../js/devices/defs/yamaha-ex-voice.js';
import { voiceObj, paramMsg } from '../../js/devices/defs/yamaha-ex5.js';

const [dir, file, out] = process.argv.slice(2);
const ctx = { deviceId: 0, channel: 0, data: {} };
const base = voiceFromBulk(unpack7(parseExBulk(Array.from(readFileSync(`${dir}/${file}`))).raw));
const steps = [{ label: `voice ${file}`, msgs: voiceObj.toSyx(base, ctx), expect: Array.from(voiceToBulk(base)) }];
for (const p of voiceObj.params.filter((x) => x.engine === 'an' && x.section === 'el2')) {
  const { min: lo, max: hi } = paramRange(p);
  for (const v of [hi, lo]) {
    const d = Uint8Array.from(base);
    writeParam(d, p, v);
    steps.push({ label: `${p.key} ${p.label} = ${v}`, before: voiceObj.toSyx(base, ctx), msgs: [paramMsg(p, readParam(d, p), ctx)], expect: Array.from(voiceToBulk(d)), own: Array.from({ length: p.size || 1 }, (_, i) => p.offset + i) });
  }
}
writeFileSync(out, JSON.stringify(steps));
console.log(steps.length, 'steps');
