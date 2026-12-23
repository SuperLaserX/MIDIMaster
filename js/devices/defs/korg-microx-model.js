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
import * as LE from './korg-tritonle-data.js';
import * as TRD from './korg-tr-data.js';
import { EVENT_START } from './korg-tritonle-seq.js';
import { KORG_TR_SETUP } from './unit-setup-common.js';

// oldStatus: combinations saved with this editor before 2026-12-22 may hold a timbre's EXT as 2 (docs/devices/korg-microx.md).
export const MICROX = Object.freeze({
  key: 'microX', id: 'korg-microx', name: 'microX', member: 9, variant: '9', allFlag: 1,
  programBanks: 5, programs: 640, ext: true, intKits: 32, gmBank: 5, arpUsers: 251,
  multisamples: X.MULTISAMPLES, drumsamples: X.DRUMSAMPLES, data: X,
  labels: X.MICROX_LABELS, initProgram: X.INIT_PROGRAM,
  fileId: 'KX25', port: /micro\s*x/i, joystick: true, editor: 'microX Editor', oldStatus: true,
});
export const X50 = Object.freeze({
  key: 'X50', id: 'korg-x50', name: 'X50', member: 1, variant: '1', allFlag: 0,
  programBanks: 4, programs: 512, ext: false, intKits: 16, gmBank: 5, arpUsers: 251,
  multisamples: X.X50_MULTISAMPLES, drumsamples: X.X50_DRUMSAMPLES, data: X,
  labels: {}, initProgram: X.X50_INIT_PROGRAM,
  fileId: 'KX50', port: /\bx\s*-?\s*50\b/i, joystick: false, editor: 'X50 Editor', oldStatus: true,
});
export const MODELS = [MICROX, X50];
/** The TRITON Le (OS 1.5.1, the microX's ancestor; re/korg/triton/work/notes.txt, docs/devices/korg-triton-le.md): family
 *  63, members 01 Le 61 / 0A Le 76 / 13 Le 88; program banks A-D (G = bank 4), no Tone Adjust (a 352-byte
 *  combination), drum kits 00-15 INT, 16-23 User, 24-32 GM, arpeggio patterns U000-U199 INT, U200-U215 User; the
 *  sequencer's songs in place of the multis (TABLE 11: the multi's 576 bytes, then the song's own); RAM multisamples and
 *  the Le 88's Piano bank; MIDI IN / OUT only. Its tables: korg-tritonle-data.js (the microX's, patched). */
/** bankIds: a sample bank's stored byte is not its place in the unit's list but an id: ROM 0, RAM 1, then the id in the
 *  header of the sample memory itself (TR 0x0050EA24, TRITON Le 0x00501290, TRITON-Rack 0x00528CF4). The TR's OS makes
 *  its EX bank's header: 127. A board's (the Le 88's Piano, an EXB-PCM) is on the board only, so the editor shows the id. */
export const TRITON_LE = Object.freeze({
  key: 'TritonLe', id: 'korg-triton-le', name: 'TRITON Le', family: 0x63, member: 1, members: [0x01, 0x0a, 0x13], variant: '9', allFlag: null,
  programBanks: 4, programs: 512, ext: false, intKits: 16, kits: 24, gmKits: 9, gmBank: 4, arpUsers: 216, arpIntUsers: 200, arpFormat: 'le',
  toneAdjust: false, song: true, songs: 200, cueLists: 20, trackNameAt: 0x24c, arpTestGroup: 0x39, arpTestCount: 14, bankIds: [[0, 'ROM'], [1, 'RAM']], board: 'Piano board', boardFor: ['ms'],
  size: { program: 444, combination: 352, multi: 3896, global: 850, drumkit: 4112, arppattern: 320, extcontrol: 0 },
  multisamples: LE.MULTISAMPLES, drumsamples: LE.DRUMSAMPLES, data: LE,
  labels: X.MICROX_LABELS, initProgram: LE.INIT_PROGRAM,
  fileId: null, port: /triton/i, joystick: true, usb: false, editor: null, oldStatus: true,
  os: '1.5.1', idVersion: [0x05, 0x00, 0x01, 0x00], eventStart: EVENT_START,
  progPlay3: [14, 15, 22, 25], combiPlay0b: [6, 7, 14, 15],
});
/** The TR (OS 1.0.4), the TRITON Le's successor: the same family byte, data format and messages; its own members, EX
 *  samples (their bank is stored as 127: bankIds), USB MIDI and MIDI Clock Ext-USB, sequencer addresses. Its tables:
 *  korg-tr-data.js (what differs from the Le's, from the TR's own OS image: docs/devices/korg-tr.md). */
export const TR = Object.freeze({
  ...TRITON_LE,
  key: 'TR', id: 'korg-tr', name: 'TR', member: 0x19, members: [0x19, 0x22, 0x2b], bankIds: [[0, 'ROM'], [1, 'RAM'], [127, 'EX']], board: null, boardFor: [],
  multisamples: TRD.MULTISAMPLES, drumsamples: TRD.DRUMSAMPLES, sampleBanks: { 127: { ms: TRD.EX_MULTISAMPLES, ds: TRD.EX_DRUMSAMPLES } }, data: TRD,
  initProgram: TRD.INIT_PROGRAM,
  // its USB descriptors: product "TR", ports "TR _ KEYBOARD" / "TR _ SOUND" (never a Roland TR-808, TR-8S or a TR-Rack)
  port: /^(?:\d+\s*-\s*)?(?:korg(?: inc\.?)?\s+)?TR(?=$|:|\s+(?:\d+\s*)?(?:_\s*)?(?:$|SOUND|KEYBOARD|MIDI))/i, usb: true, oldStatus: false,
  os: '1.0.4', idVersion: [0x00, 0x00, 0x01, 0x00], eventStart: 0x011a7de8, unitSetup: KORG_TR_SETUP,
});
/** Every model built on korg-microx (the TRITON Le and TR have their own family byte: MODELS keeps the 7A pair). */
export const ALL_MODELS = [MICROX, X50, TRITON_LE, TR];
/** A model's parameter tables (korg-microx-data.js; a later model of the family may carry its own: model.data). */
export const tablesOf = (model) => model?.data || X;
/** The 7A model of an identity member, or null. */
export const byMember = (m) => MODELS.find((x) => x.member === m) || null;
/** A parameter label as the model's pages show it (the microX replaces some of the X50's at page start). */
export const labelOf = (model, label) => (model?.labels?.[label] ?? label);
/** The user program banks' letters. */
export const programBankLetters = (model) => ['A', 'B', 'C', 'D', 'E'].slice(0, (model || MICROX).programBanks);
/** User drum kits (the microX / X50: 40; the TRITON Le: 24), then the GM kits (8 / 9). */
export const kitCount = (model) => (model || MICROX).kits ?? 40;
export const gmKitCount = (model) => (model || MICROX).gmKits ?? 8;
/** A drum kit's number as the model's pages show it: 00(INT) ... / ...(User) / ...(GM). */
export const kitLabel = (model, i) => `${String(i).padStart(2, '0')}(${i >= kitCount(model) ? 'GM' : i >= (model || MICROX).intKits ? 'User' : 'INT'})`;
/** Stored items of each kind (the TRITON Le's songs live in its sequencer memory: no fixed multi slots). */
export const countsOf = (model) => ({ program: model.programs, combination: 384, multi: model.song ? 0 : 128, drumkit: kitCount(model), arppattern: model.arpUsers, extcontrol: model.ext ? 64 : 0 });
