// V-Synth GT: the values of the OS's INIT TONE and INIT PATCH that differ from its parameter tables' defaults
// (read from the running OS after its own initialisation; tests/roland-vsynthgt-emu.test.js compares the two).

import { writeParam } from '../../core/model/memmap.js';
import { TONE, PATCH } from './roland-vsynthgt-fw.js';
import { toneBuilt, patchBuilt, toneDefaults, patchDefaults, pOf, TONE_SLOTS, PATCH_SLOTS, slotDefaults, ZONES } from './roland-vsynthgt-core.js';

const HALL = { 2: 15, 8: 29, 9: 22, 10: 7, 11: 40, 12: 60, 13: 41, 14: 60, 15: 40, 16: 6, 17: 33, 18: 2, 19: 36, 20: 19, 21: 10, 22: 50 };
const setName = (d, name) => { for (let i = 0; i < 12; i++) d[i] = Math.max(32, Math.min(125, String(name ?? '').charCodeAt(i) || 32)); return d; };
export { setName };

function effects(d, built, slots, T) {
  const set = (k, name, v) => writeParam(d, pOf(built, k, name), v);
  set('ch', 'Chorus Type', 1); set('rv', 'Reverb Type', 4);
  for (const b of slots) if (b.kind === 'chorus' || b.kind === 'reverb') slotDefaults(d, b, T);
  set('ch', 'Chorus Parameter 6', 121); set('ch', 'Chorus Parameter 7', 8);
  for (const [n, v] of Object.entries(HALL)) set('rv', `Reverb Parameter ${n}`, v);
  for (let n = 1; n <= 32; n++) set('st0', `Step ${n} Velocity`, 101);
  return set;
}
const once = (make) => { let d = null; return () => Uint8Array.from(d ??= make()); };
export const initTone = once(() => {
  const d = setName(toneDefaults(), 'INIT TONE');
  const set = effects(d, toneBuilt, TONE_SLOTS, TONE);
  set('c', 'T-FX Switch', 1);
  [98, 99, 103, 104, 1, 97, 105, 106].forEach((v, i) => set('c', `Matrix Control ${i + 1} Source`, v));
  for (const [name, v] of [['Dest 1', 18], ['Sens 1', 78], ['Dest 2', 39], ['Sens 2', 78]]) set('c', `Matrix Control 5 ${name}`, v);
  for (const [t, v] of [[2, 31], [3, 32], [4, 57]]) set('sq', `Track ${t} Destination`, v);
  for (const [n, v] of [[1, 104], [2, 97], [3, 98], [4, 99], [5, 108], [7, 105], [8, 106]]) set('ap', `Control Assign Dest ${n} Source`, v);
  set('ap', 'AP-S Phrase Model', 3);
  for (let z = 0; z < ZONES; z++) {
    for (const [name, v] of [['MOD Switch', 1], ['TVA Switch', 1], ['Chorus Send Level', 100], ['Reverb Send Level', 64], ['OSC 1 Switch', 1], ['OSC 1 Loop Sw', 1], ['OSC 2 Analog Waveform', 11], ['OSC 2 Loop Sw', 1]]) set(`t${z}`, name, v);
    set(`e${z}`, 'Env 13 Release Time', 15); set(`e${z}`, 'Env 13 Velocity Curve', 1);
    set(`ca${z}`, 'COSM Switch', 1); set(`ca${z}`, 'COSM Type', 10); set(`cb${z}`, 'COSM Type', 7);
  }
  for (const b of TONE_SLOTS) if (b.kind === 'cosm' || b.kind === 'aps') slotDefaults(d, b, TONE);
  return d;
});
export const initPatch = once(() => {
  const d = setName(patchDefaults(), 'INIT PATCH');
  const set = effects(d, patchBuilt, PATCH_SLOTS, PATCH);
  set('p0', 'Receive Switch', 1);
  return d;
});
