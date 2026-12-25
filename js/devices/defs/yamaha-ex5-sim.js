// A simulated EX5 (the demo and the tests): it answers every request of the editor as the unit does (docs/devices/yamaha-ex5.md): the edit
// buffers, 4 x 128 voices, 128 performances, 16 user VL voices; it takes bulks, parameter changes, program changes and STORE by remote
// keys. The voice edit buffer holds one voice, normal or drum, as in the unit. Its voices are plain ones of our own.

import { exBulk, parseExBulk, parseExParam, isExRequest, unpack7, pack7, EX_ID, VL_ID } from './yamaha-ex-sysex.js';
import { COMMON, ELEMENT, initVoice, voiceFromBulk, voiceToBulk, setVoiceName } from './yamaha-ex-voice.js';
import { initDrum, drumFromBulk, drumToBulk, isDrumData } from './yamaha-ex-drum.js';
import { initPerf, PERF_SIZE, PERF_COMMON_SIZE, PART_SIZE, PARTS, partBase } from './yamaha-ex-perf.js';
import { initVl, isVlBulk, decodeVl, vlMsg } from './yamaha-ex-vl.js';
import { setVlName } from './yamaha-vl.js';

const BANK = { 1: 'Preset 1', 2: 'Preset 2', 3: 'Demo', 4: 'Demo 2' }, LSB = { 0: 1, 1: 2, 2: 3, 3: 4 };
const n3 = (i) => String(i + 1).padStart(3, '0');

/** objects: { voice, drum, perf, vl } of the definition: their receive() takes the parameter changes. keys: its REMOTE table. */
export function ex5Simulator({ objects, keys }) {
  const kept = new Map();
  /** Voice i of bulk bank b: { drum, d }. The last eight of each bank are drum voices. */
  const voice = (b, i) => {
    const k = b * 128 + i, drum = i >= 120;
    if (!kept.has(k)) { const d = drum ? initDrum() : initVoice(); setVoiceName(d, `${drum ? 'Kit' : BANK[b]} ${n3(i)}`); kept.set(k, { drum, d }); }
    return kept.get(k);
  };
  const copy = ({ drum, d }) => ({ drum, d: Uint8Array.from(d) });
  const perfs = Array.from({ length: 128 }, (_, i) => objects.perf.setName(initPerf(), `Demo ${n3(i)}`));
  const vls = Array.from({ length: 16 }, (_, i) => setVlName(initVl(), `Demo ${n3(i)}`));
  const state = { edit: copy(voice(3, 0)), perf: Uint8Array.from(perfs[0]), vl: Uint8Array.from(vls[0]), slot: { b: 3, i: 0 }, msb: 63, lsb: 2, storing: false, voice, perfs, vls };

  const packed = (n, addr, u) => exBulk(n, EX_ID, addr, pack7(u)), bytesOf = (v) => (v.drum ? drumToBulk(v.d) : voiceToBulk(v.d));
  function answer(raw) {
    const n = raw[2] & 15, [ah, am, al] = raw.slice(4, 7), addr = [ah, am, al];
    if (raw[3] === VL_ID) return ah === 0x20 ? vlMsg(n, state.vl) : ah === 0x31 && al < 16 ? vlMsg(n, vls[al], addr) : null;
    if (ah === 0x40) return packed(n, addr, bytesOf(state.edit));
    if (ah >= 0x51 && ah <= 0x54) return packed(n, addr, bytesOf(voice(ah - 0x50, al)));
    if (ah === 0x10) return packed(n, addr, state.perf.subarray(0, PERF_COMMON_SIZE));
    if (ah >= 0x30 && ah < 0x30 + PARTS) return packed(n, addr, state.perf.subarray(partBase(ah - 0x30), partBase(ah - 0x30) + PART_SIZE));
    return ah === 0x11 ? packed(n, addr, perfs[al]) : null;
  }
  const fromBulk = (u) => (isDrumData(u) ? { drum: true, d: drumFromBulk(u) } : { drum: false, d: voiceFromBulk(u) });
  function change(raw) {
    const ctx = { deviceId: raw[2] & 15 }, take = (key, d) => objects[key].receive(raw, d, ctx) ?? d, a = raw[4];
    if (raw[3] === VL_ID) state.vl = take('vl', state.vl);
    else if (a === 0x10 || (a >= 0x30 && a <= 0x3f)) state.perf = take('perf', state.perf);
    else state.edit.d = take(state.edit.drum ? 'drum' : 'voice', state.edit.d);
  }
  function take(raw) {
    const b = parseExBulk(raw);
    if (b) {
      if (!b.ok) return;
      const [ah, , al] = b.addr;
      if (b.id === VL_ID) { if (isVlBulk(raw, [0x20, 0, 0])) state.vl = decodeVl(raw); else if (ah === 0x31 && al < 16) vls[al] = decodeVl(raw); }
      else if (ah === 0x40 && b.addr[1] === 0 && al === 0) state.edit = fromBulk(unpack7(b.raw));
      else if (ah === 0x53 || ah === 0x54) kept.set((ah - 0x50) * 128 + al, fromBulk(unpack7(b.raw)));
      else if (ah === 0x11) perfs[al] = Uint8Array.from(unpack7(b.raw).subarray(0, PERF_SIZE));
      else if (ah === 0x60) state.edit.d.set(unpack7(b.raw).subarray(0, ELEMENT), COMMON + b.addr[1] * ELEMENT); // one element or drum key
      else if (ah < 0x40) change(raw);
      return;
    }
    const p = parseExParam(raw);
    if (!p) return;
    if (p.id === EX_ID && p.addr[0] === 0x0a) { // a panel key: STORE, ENTER, INC / YES
      if (!p.value) return;
      const key = p.addr[2];
      if (key === keys.STORE) state.storing = true;
      else if (key === keys.EXIT) state.storing = false;
      else if (key === keys.INC && state.storing && state.slot.b > 2) { kept.set(state.slot.b * 128 + state.slot.i, copy(state.edit)); state.storing = false; }
      return;
    }
    change(raw);
  }
  return {
    state,
    handle(raw) {
      const kind = raw[0] & 0xf0;
      if (raw[0] === 0xf0) {
        if (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 2, 0x33, 0, 0, 0, 0x7e, 0xf7]];
        if (isExRequest(raw)) { const r = answer(raw); return r ? [r] : []; }
        take(raw);
      } else if (kind === 0xb0 && raw[1] === 0) state.msb = raw[2];
      else if (kind === 0xb0 && raw[1] === 32) state.lsb = raw[2];
      else if (kind === 0xc0 && state.msb === 63) {
        if (state.lsb === 64) state.perf = Uint8Array.from(perfs[raw[1]]);
        else if (LSB[state.lsb]) { state.slot = { b: LSB[state.lsb], i: raw[1] }; state.edit = copy(voice(state.slot.b, state.slot.i)); }
      }
      return [];
    },
  };
}
