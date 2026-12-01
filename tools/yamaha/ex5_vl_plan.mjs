// Live-check plan for the EX5 VL side (tools/yamaha/ex5live.py check PLAN.json): the VL voice (element 1 as the VL
// element) and the VL element data (Table 7: VL edit buffer 57 20 00 00, user VL voice 57 31 00 nn).
// usage: node tools/yamaha/ex5_vl_plan.mjs BACKUP_DIR OUT.json [element|data|extend|an]
// (an: the AN element view of element 1 on Int1 006 "Snoop Bass", every parameter at its maximum and minimum)
import { readFileSync, writeFileSync } from 'node:fs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import { parseExBulk, unpack7 } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { voiceFromBulk, voiceToBulk } from '../../js/devices/defs/yamaha-ex-voice.js';
import { voiceObj, paramMsg } from '../../js/devices/defs/yamaha-ex5.js';
import { vlObj, initVl } from '../../js/devices/defs/yamaha-ex-vl.js';
import { setVlName } from '../../js/devices/defs/yamaha-vl.js';

const [dir, out, only] = process.argv.slice(2);
const ctx = { deviceId: 0, channel: 0, data: {} };
const load = (f) => voiceFromBulk(unpack7(parseExBulk(Array.from(readFileSync(`${dir}/${f}`))).raw));
const steps = [];

// 1. VL voices as the editor sends them (to the voice edit buffer)
for (const f of ['voice-pre1-077.syx', 'voice-pre2-097.syx', 'voice-int1-021.syx', 'voice-int2-037.syx']) {
  const d = load(f);
  steps.push({ label: `VL voice ${f}`, msgs: voiceObj.toSyx(d, ctx), expect: Array.from(voiceToBulk(d)) });
}
// 2. the VL element's parameters (element 1 of Pre1 077 "Trumpet") at their maximum and minimum; not the VL wave
// (the unit loads the new wave's EQ with it)
const tp = load('voice-pre1-077.syx');
for (const p of voiceObj.params.filter((x) => x.engine === 'vl' && x.label !== 'VL Wave')) {
  const { min: lo, max: hi } = paramRange(p);
  for (const v of [hi, lo]) {
    const d = Uint8Array.from(tp);
    writeParam(d, p, v);
    steps.push({ label: `${p.key} ${p.label} = ${v}`, before: voiceObj.toSyx(tp, ctx), msgs: [paramMsg(p, readParam(d, p), ctx)], expect: Array.from(voiceToBulk(d)), own: [p.offset] });
  }
}
// 3. the VL element data: InitVL into the VL edit buffer, then every 9th parameter at its maximum and minimum
const vl = initVl();
const vlStep = (label, before, msgs, d, addr = [0x20, 0, 0]) => steps.push({ label, read: 'vl', addr, before, msgs, expect: Array.from(d) });
vlStep('VL edit buffer: InitVL', [], vlObj.toSyx(vl, ctx), vl);
let n = 0;
for (const p of vlObj.params) {
  if (p.readOnly || n++ % 9) continue;
  const r = p.dynamic ? { ...paramRange(p), ...p.dynamic(vl) } : paramRange(p);
  const { min: lo, max: hi } = r;
  for (const v of [hi, lo]) {
    const d = Uint8Array.from(vl);
    writeParam(d, p, v);
    vlStep(`vl ${p.label} = ${v}`, vlObj.toSyx(vl, ctx), [vlObj.sendParam(p, readParam(d, p), d, ctx)], d);
  }
}
// 4. store a user VL voice (VL272) and put InitVL back
const named = setVlName(Uint8Array.from(vl), 'EDITOR VL');
vlStep('store VL272 "EDITOR VL"', [], vlObj.slots.store(0, 15, ctx, named), named, [0x31, 0, 0x0f]);
vlStep('VL272 back to InitVL', [], vlObj.slots.store(0, 15, ctx, vl), vl, [0x31, 0, 0x0f]);
// 5. the child reed resonance frequency with Extend Control off and on (the unit clamps the offsets)
const extP = vlObj.params.find((p) => p.label === 'Embouchure Child Reed Resonance Freq Extend Control');
for (const ext of [0, 1]) {
  for (const label of ['Embouchure Child Reed Resonance Freq Control(max)', 'Embouchure Child Reed Resonance Freq Control Offset(max) 2', 'Embouchure Child Reed Resonance Freq Control Offset(min) 2']) {
    const p = vlObj.params.find((x) => x.label === label);
    const b = Uint8Array.from(vl);
    writeParam(b, extP, ext);
    for (const v of [p.max, p.min, 300, -300].filter((x) => x >= p.min && x <= p.max)) {
      const d = Uint8Array.from(b);
      writeParam(d, p, v);
      vlStep(`extend ${ext}: ${label} = ${v}`, vlObj.toSyx(b, ctx), [vlObj.sendParam(p, readParam(d, p), d, ctx)], d);
    }
  }
}
// 6. breakpoints the unit stores differently (two-point groups): a row of values
for (const label of ['Vibrato Speed Breakpoint 1', 'Vibrato Speed Breakpoint 2', 'Amplitude & Filter EG Attack Rate 2 Breakpoint 2', 'Pipe/String Short Length Breakpoint 5']) {
  const p = vlObj.params.find((x) => x.label === label);
  for (const v of [0, 20, 40, 50, 60, 70, 80, 100, 127]) {
    const d = Uint8Array.from(vl);
    writeParam(d, p, v);
    vlStep(`extend bp: ${label} = ${v}`, vlObj.toSyx(vl, ctx), [vlObj.sendParam(p, v, d, ctx)], d);
  }
}
// 7. the AN element (element 1 of an AN voice)
const sb = load('voice-int1-006.syx');
for (const p of voiceObj.params.filter((x) => x.engine === 'an')) {
  const { min: lo, max: hi } = paramRange(p);
  for (const v of [hi, lo]) {
    const d = Uint8Array.from(sb);
    writeParam(d, p, v);
    steps.push({ label: `${p.key} ${p.label} = ${v}`, before: voiceObj.toSyx(sb, ctx), msgs: [paramMsg(p, readParam(d, p), ctx)], expect: Array.from(voiceToBulk(d)), own: [p.offset] });
  }
}
const pick = { element: (x) => x.label.startsWith('e1_vl'), data: (x) => x.read === 'vl' && !x.label.startsWith('extend'), extend: (x) => x.label.startsWith('extend'), an: (x) => x.label.startsWith('e1_an') }[only];
const sel = pick ? steps.filter(pick) : steps;
writeFileSync(out, JSON.stringify(sel));
console.log(sel.length, 'of', steps.length, 'steps');
