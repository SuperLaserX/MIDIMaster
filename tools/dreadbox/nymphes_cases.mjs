// The editor's side of the Nymphes emulator check (tools/dreadbox/nymphes_check.py): frames and payloads the editor
// makes, every field with a value of its own, written to re/nymphes/check/cases.json.
// usage: node tools/dreadbox/nymphes_cases.mjs
import fs from 'node:fs';
const R = new URL('../../js/devices/defs/', import.meta.url);
const N = await import(new URL('dreadbox-nymphes-preset.js', R));
const { default: def, initPreset } = await import(new URL('dreadbox-nymphes.js', R));

// every float field its own value (k+1)/1024, every integer its own small value; the optional fields present or not
function distinct(withOptional) {
  const d = new Uint8Array(N.MODEL_SIZE);
  const want = {};
  let k = 0;
  for (const [key, f] of N.FIELDS) {
    if (!withOptional && N.PRESENT.has(key)) { k++; continue; }
    if (f.kind === 'f') { N.setF(d, key, Math.fround((k + 1) / 1024)); want[key] = Math.fround((k + 1) / 1024); }
    else {
      const v = key === 'voice_mode' ? 4 : key === 'legato' ? 1 : key.startsWith('lfo_settings') ? (k % 3) + 1 : key.endsWith('.root') ? 36 + k % 40 : (k % 24) - 12;
      N.setI(d, key, v); want[key] = v;
    }
    k++;
  }
  return { d, want };
}
const hex = (b) => Buffer.from(b).toString('hex');
const cases = [];
for (const [name, withOptional] of [['every field (optional reverb depths absent)', false], ['every field (optional reverb depths present)', true]]) {
  const { d, want } = distinct(withOptional);
  cases.push({ name, payload: hex(N.encodePayload(d)), frame: hex(N.encodeFrame(d, { flag: 0 })), store: hex(N.encodeFrame(d, { flag: 1, page: 0, bank: 4, preset: 6 })), want });
}
const init = initPreset();
cases.push({ name: 'the editor\'s init preset', payload: hex(N.encodePayload(init)), frame: hex(N.encodeFrame(init, { flag: 0 })), want: {} });
// the demo presets of the simulator, as the Branch Library would send them back
const sim = def.simulate();
const dump = sim.handle(Uint8Array.from([0xf0, 0x00, 0x21, 0x35, 0x00, 0x06, 0x02, 0xf7]));
cases.push({ name: 'simulator factory G7 as dumped', payload: hex(N.decodeFrame(dump[97]).payload), frame: hex(dump[97]), want: {} });
// fields: key -> {offset in the editor's layout, kind}
fs.mkdirSync(new URL('../../re/nymphes/check/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../../re/nymphes/check/cases.json', import.meta.url), JSON.stringify({ fields: Object.fromEntries(N.FIELDS), optional: [...N.PRESENT.keys()], cases }, null, 1));
console.log('cases', cases.length);
