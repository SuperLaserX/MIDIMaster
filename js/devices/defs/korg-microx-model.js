// Korg microX and X50: one OS (1.05), two models. The OS reads bit 6 of its model byte 0x0C5D862C (set: microX) and
// differs only where it says so (re/korg/microx/work/fw_params.md section 8, docs/devices/korg-x50.md):
// - identity member 09 (microX) / 01 (X50); all data (50) header byte 5 = 1 / 0;
// - program banks A-E / A-D (bank select 00.00-00.04 / 00.00-00.03; G and g(d) the same);
// - external control sets (knob SELECT C, 6E / 6F, GLOBAL > Ext. Control) on the microX only;
// - the ROM lists: 642 multisamples and 929 drumsamples / 470 and 518 (the boot points the names at the model's
//   tables, 0x0C09DDF4);
// - drum kits 00-31 INT and 32-39 User / 00-15 INT and 16-39 User (FUN_0c03c018);
// - the joystick (microX: JS X, JS+Y, JS-Y) / pitch bend and modulation wheels (X50): the value texts that name them
//   ("1\f<X50>\f9\f<microX>" specs) and the labels the microX's pages put in place of the X50's at page start.
import * as X from './korg-microx-data.js';

export const MICROX = Object.freeze({
  key: 'microX', id: 'korg-microx', name: 'microX', member: 9, variant: '9', allFlag: 1,
  programBanks: 5, programs: 640, ext: true, intKits: 32,
  multisamples: X.MULTISAMPLES, drumsamples: X.DRUMSAMPLES,
  labels: X.MICROX_LABELS, initProgram: X.INIT_PROGRAM,
  fileId: 'KX25', port: /micro\s*x/i, joystick: true, editor: 'microX Editor',
});
export const X50 = Object.freeze({
  key: 'X50', id: 'korg-x50', name: 'X50', member: 1, variant: '1', allFlag: 0,
  programBanks: 4, programs: 512, ext: false, intKits: 16,
  multisamples: X.X50_MULTISAMPLES, drumsamples: X.X50_DRUMSAMPLES,
  labels: {}, initProgram: X.X50_INIT_PROGRAM,
  fileId: 'KX50', port: /\bx\s*-?\s*50\b/i, joystick: false, editor: 'X50 Editor',
});
export const MODELS = [MICROX, X50];
/** The model of an identity member, or null. */
export const byMember = (m) => MODELS.find((x) => x.member === m) || null;
/** A parameter label as the model's pages show it (the microX replaces some of the X50's at page start). */
export const labelOf = (model, label) => (model?.labels?.[label] ?? label);
/** The user program banks' letters. */
export const programBankLetters = (model) => ['A', 'B', 'C', 'D', 'E'].slice(0, (model || MICROX).programBanks);
/** A drum kit's number as the model's pages show it: 00(INT) ... / ...(User). */
export const kitLabel = (model, i) => `${String(i).padStart(2, '0')}(${i >= (model || MICROX).intKits ? 'User' : 'INT'})`;
/** Stored items of each kind. */
export const countsOf = (model) => ({ program: model.programs, combination: 384, multi: 128, drumkit: 40, arppattern: 251, extcontrol: model.ext ? 64 : 0 });
