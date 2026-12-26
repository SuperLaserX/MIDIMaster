// Korg modwave: the Performance and Program data the editor keeps: the shared model (korg-cp-model.js) with the
// modwave's own starting sounds, effect and type defaults and key codes (no DOM).

import * as PB from './korg-modwave-pb.js';
import { createModel } from './korg-cp-model.js';
import { FX, MEMBER, INIT_PERFORMANCE, INIT_INFO, INIT_PROGRAM, INIT_PROGRAM_INFO, STEPS } from './korg-modwave-init.js';
import { CODES } from './korg-modwave-keys.js';

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const M = createModel({
  // size: every sound's data is at least this long, the same as init(), so a library patch loaded into init() (the
  // generic objectFromPatch) is neither cut nor left with init's bytes behind it. Of 1,797 performances and 761 programs
  // (the user's files) the largest holds 43,280 and 20,604 bytes: with the room for edits, 59,664 and 36,988.
  kinds: Object.freeze({
    perf: { magic: [0x4d, 0x57, 0x50, 0x46], type: 'Performance', label: 'Performance', size: 65536 }, // "MWPF"
    prog: { magic: [0x4d, 0x57, 0x50, 0x47], type: 'Program', label: 'Program', size: 40960 },          // "MWPG"
  }),
  voice: 'DwxModel',
  codes: CODES,
  fx: FX,
  members: MEMBER,
  steps: STEPS,
  init() {
    const perf = b64(INIT_PERFORMANCE);
    const info = b64(INIT_INFO);
    // the unit's " Init Program" (OS 2.2.1's: its Init Performance's layer A Program, with its own ObjectInfo); without
    // one, that layer as a .mwprog holds it (its ObjectInfo: name, the user category)
    if (INIT_PROGRAM && INIT_PROGRAM_INFO) return { perf, info, prog: b64(INIT_PROGRAM), progInfo: b64(INIT_PROGRAM_INFO) };
    const p = PB.decode(perf, 'Performance').track[0].instrument_track.Program;
    const name = String(p.name || 'Init Program').trim() || 'Init Program';
    const progInfo = PB.encode(PB.create('ObjectInfo', { name, instrument_main_category: ['User', 'None'], product: 'x19110' }));
    return { perf, info, prog: PB.encode(p), progInfo };
  },
});

export const {
  KINDS, hex, unhex, kindOf, pack, CutShort, isCut, unpack, initPerformance, initProgram, initData, initModel, model,
  commit, batch, segsOf, shortKey, longKey, segsOfKey, heldType, nav, messageAt, rawAt, num, putAt, putBytes,
  putString, touchPath, listAt, resizeList, absentDefault, readU, writeU, oneofs, memberOf, hasDefault, defaultMember,
  newStep, setMember, FX_DEFAULTS, setEffectType, SOURCE_DESCS, isSourceDesc, sourceOf, sourceU, readSource,
  writeSource, BUS_DESCS, readBus, writeBus, modulationsUnder, modulationOf, addModulation, removeModulation, valueOf,
  writeIntensity,
} = M;
