// Alesis Quadraverb Plus: the Quadraverb with the v2 software (v2.03, "QUADRAVERB Plus"; the EPROM also
// runs in a v1 Quadraverb). Same SysEx as the Quadraverb (F0 00 00 0E 02, opcodes 01-04, receiver BC2F)
// and the same 128-byte program, with three more configurations (RING→DL→REVERB, RESONATOR→DL→REV,
// SAMPLING), a fourth delay type (multi-tap: eight taps kept in 40 program bytes, TAP_MAP) and more mix
// pages; bytes the v1 left spare hold the new pages. See docs/devices/alesis-quadraverb-plus.md.

import * as FW from './alesis-quadraverb-plus-fw.js';
import { makeQuadraverb, quadraverbUnit } from './alesis-quadraverb-common.js';

export { FIRMWARE, CONFIGS, DESCS, FORMATS, PAGES, TARGETS, PRESET_COUNT, TAP_MAP, TAP_DEFAULTS, TAP_RESET } from './alesis-quadraverb-plus-fw.js';
export { SIZE, PACKED, EDIT, ALL, USER_COUNT, FUNCS, pack, unpack, valueBytes, valueOf } from './alesis-quadraverb-common.js';

// What the v2.03 set-up rewrites (checked in the emulator): as v1.07 (flange, PING PONG, the REVERSE gate and REVERB
// INPUT 1 of 3 BAND EQ->REVERB), the delay limits of table 8269 (RESONATOR->DL->REV 720 / 320 / 320 ms, below its pages'
// 800 / 400; every page edit but the delay times applies them), the DELAY TYPE page to and from MULTI TAP (5BAND EQ->PCH->DLY) setting the 40 tap bytes (1380), and a
// TAP x DELAY TIME limited to 1500 ms less the other taps.
export const DELAY_LIMITS = [[800, 400, 400], [800, 400, 400], [1500, 750, 750], [1500, 750, 750], [1500, 1500, 1500], [800, 400, 400], [720, 320, 320], [0, 0, 0]];
const UNIT = quadraverbUnit({
  pitch: { cfgs: [0, 3], flange: [2, 3] }, delay: { pingPong: 2, limits: DELAY_LIMITS, everyPage: true }, reverse: { cfgs: [4] }, input1: { cfgs: [4] },
  multiTap: { cfg: 3, type: 3, map: FW.TAP_MAP, defaults: FW.TAP_DEFAULTS, reset: FW.TAP_RESET, total: 1500 },
});

const Q = makeQuadraverb(FW, {
  id: 'alesis-quadraverb-plus', name: 'Quadraverb Plus', model: 0x02, family: 'alesis-quadraverb', unit: UNIT, emulated: 'v2.03 and v2.02',
  has: { reverb: [0, 1, 4, 5, 6], delay: [0, 1, 2, 3, 5, 6], pitch: [0, 3], lezlie: [1] },
});
export const { firmware, presetWith, msg, isQuadraverb, cfgOf, pageList, locate, formatValue, targetName, fitProgram, unitLoad, fixTargets, nameOf, setName, presetData, initMidi, SLOTS, SPARE, _test } = Q;
export default Q.def;
