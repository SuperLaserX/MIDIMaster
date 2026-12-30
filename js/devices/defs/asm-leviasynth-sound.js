// ASM Leviasynth: the texts inside a sound and a Multi, and a plain starting sound of our own (no preset of ASM's).
import { byteName } from '../generic/namefield.js';
import * as X from './asm-leviasynth-codec.js';
import { AT, MULTI_AT } from './asm-leviasynth-data.js';
import { set, spread } from './asm-leviasynth-params.js';

/** A text of up to `length` characters closed by a 0 when the field has room for one. */
export const textAt = (at, length, room = 20) => {
  const n = byteName({ at, length, pad: 0 });
  return { ...n, help: `${length} characters: letters, digits and signs`, get: (d) => { const z = d.subarray(at, at + length).indexOf(0); return n.get(z < 0 ? d : Uint8Array.from(d.subarray(0, at + length), (v, i) => (i >= at + z ? 0 : v))); },
    set: (d, t) => { n.set(d, t); d.fill(0, at + length, at + room); return d; } };
};
export const NAME = textAt(AT.Name, 16);
export const CATEGORY = { ...textAt(AT.Category, 16), label: 'Category', section: 'voice', card: 'About the sound' };
export const AUTHOR = { ...textAt(AT.Author, 16), label: 'Sound designer', section: 'voice', card: 'About the sound' };
export const MACROS = Array.from({ length: 8 }, (_, m) => ({ ...textAt(AT.macro_rename_patch_buffer + 10 * m, 8, 10), label: `Macro ${m + 1} name`, section: 'macros', card: `Macro ${m + 1}` }));
export const MULTI_NAME = textAt(MULTI_AT.Name, 16);
export const soundName = (d) => NAME.get(d).trim();
export const multiTitle = (d) => MULTI_NAME.get(d).trim();

const START = {
  VoiceLimit: 16, Density: 4, Detune: 16, Pitchbend: 2, OscStereo: 1, OscStereoType: 2, LRDetune: 64, VibAmt: 20, VibRate: 100, GlideTime: 16, GlideCurv: 64, Snap: 1, ScaleLock: 1, Scale: 1, AlgoSelect: 1, AlgoListAlgo1: 2,
  Flt1Type: 0, Flt1Cutoff: 1024, Flt1Env1Amt: 512, Flt1Velocity: 512, Flt1LFO1Amt: 512, Flt1KeyTrk: 512, Flt1PolyAt: 512, Flt1OutputLvl: 512, Flt2Cutoff: 1024, Flt2Env2Amt: 512, Flt2Velocity: 512, Flt2LFO2Amt: 512, Flt2KeyTrk: 768, Flt2PolyAt: 512,
  VCA_OscLevel: 512, VCA_Velocity: 512, VCA_PolyAt: 512, VCA_Lfo3Amt: 512, VCA_Level: 512, VCA_PatchLevel: 512, DlyTime: 424, DlyFeedBack: 512, DlyHiDmp: 256, DlyLoDmp: 512, DlyTime_B: 12, RvbTime: 368, RvbTone: 512, RvbPreDly: 100,
  Ribbon_Keyscan: 1, Ribbon_Octave: 4, Ribbon_WheelVol: 1, Ribbon_Keylock: 1, Ribbon_Scale: 1, ArpTempo: 1200, ArpRate: 9, ArpSwing: 50, ArpGate: 50, ArpRange: 1, ArpPhrase: 1, ArpClkLock: 1, PadScale: 15, BiasEnvLevel: 512, BiasAttack: 512, BiasDecay: 512, BiasRelease: 512,
};
const START_OP = { Ratio: 16, Freq: 220, Feedback: 512, Level: 512, PolyAtAmt: 512, Keytrack: 300, EnvSustain: 1024, EnvLevel: 512, EnvAtCrv: 64, EnvDcCrv: 64, EnvRlCrv: 64, Pan: 512, VeloCurve: 64, VeloAmt: 512, StageLoop: 3, Trigger1: 1, Breakpoint: 60, LowerScale: 1024, LowerCurve: 64, UpperCurve: 64, UpperScale: 1024 };
const START_ENV = { EnvSustain: 1024, EnvLevel: 1024, EnvAttCrv: 64, EnvDecayCrv: 64, EnvRlsCrv: 64, EnvVeloCurve: 64, EnvVeloAmt: 512, EnvStageloop: 3, EnvTrigSrc1: 1 };
const START_LFO = { LfoRate: 300, LfoRate_B: 13, LfoLevel: 1024, LfoSteps: 8 };

export function initPatch() {
  const d = new Uint8Array(X.PATCH);
  set(d, 'SysVer', 120); d[AT.Color] = 21; d[AT.PatchType] = 0x46; d[AT.PatchType + 1] = 0x4d;
  const put = (o, p = '') => { for (const [k, v] of Object.entries(o)) set(d, p + k, v); };
  put(START); for (let i = 0; i < 16; i++) set(d, `VoiceMod[${i}]`, 128);
  for (let o = 0; o < 8; o++) put(START_OP, `Op[${o}].`);
  for (let e = 0; e < 5; e++) { put(START_ENV, `Env[${e}].`); put(START_LFO, `Lfo[${e}].`); for (let s = 0; s < 64; s++) set(d, `Lfo[${e}].LfoStep[${s}]`, 512); }
  for (let i = 0; i < 32; i++) set(d, `Mod_Depth[${i}]`, 512);
  for (let i = 0; i < 64; i++) { set(d, `Macro_Depth[${i}]`, 512); set(d, `Macro_Direct_Value[${i}]`, 512); }
  set(d, 'Op[0].initLvl', 1024); spread(d, 1);
  return NAME.set(d, 'Init');
}
export function initMulti() {
  const d = new Uint8Array(X.MULTI); d[0] = 120; d[MULTI_AT.Color] = 21; d[MULTI_AT.PatchType] = 0x46; d[MULTI_AT.PatchType + 1] = 0x4d;
  return MULTI_NAME.set(d, 'Init Multi');
}
/** True when a and b are the same sound for the unit: it writes the place into the search number itself (specification, 1.6). */
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i] || i === 2 || i === 3 || (i === AT.Color && !(b[i] >= 1 && b[i] <= 32)));
