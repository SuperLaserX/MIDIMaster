// Korg microKORG XL+ (2012): the microKORG XL (korg-microkorg-xl.js) with other PCM/DWGS waves, genres, factory
// programs and an auto power-off, under its own SysEx model ID. Sources (docs/devices/korg-microkorg-xl-plus.md):
// the XL+ Owner's Manual E1 (model ID 00 01 19 p.89, PCM/DWGS list p.39, A.PWR.OFF p.11 / 58, Program List p.96)
// and Korg's microKORG XL+ Sound Editor 1.0.0 (read, not run): the XL's messages under 00 01 19, an identity check for
// family 19 01, the same parameter tables and value lists as the XL Sound Editor 1.1 but for the genres, the
// PCM/DWGS names and Auto Power Off (global byte 99 bit 0), XL library data imported byte for byte. Korg publishes no
// XL+ system update or MIDI implementation, so the XL+ receiver has not run: the program, global and messages are
// the XL ones, validated against the XL OS 1.04 in an emulator, not against an XL+.
//
// What differs from the XL:
// - SysEx F0 42 3g 00 01 19 ff (the XL: 7E); identity family 19 01 (the XL: 7E 00), member not checked (as Korg's
//   XL+ Sound Editor does).
// - PCM/DWGS waves 1-28 (SG PIANO ... SYNPAD2); 29-64 are the XL ones.
// - Genres 70'S VINTAGE, ROCK, POP, HIPHOP, DANCE, DUBSTEP, ELECTRONICA, FAVORITE.
// - Global byte 99 bit 0: A.PWR.OFF (DISABLE, 4 HOURS); byte 2 bits 0-1 named Audio In Thru by the Sound Editor.

import {
  xlDevice, PROGRAM as XL_PROGRAM, GLOBAL as XL_GLOBAL, PCM_NAMES_XL_PLUS, pcmOptions, initGlobal as xlInitGlobal,
  PROGRAM_SIZE, GLOBAL_SIZE, PROGRAMS, progLabel, progOf, programChange, initProgram, nameOf, setName, VMODE,
  globalToSend, unitGlobal, xlMessages, pack, unpack,
} from './korg-microkorg-xl.js';

export { PROGRAM_SIZE, GLOBAL_SIZE, PROGRAMS, progLabel, progOf, programChange, initProgram, nameOf, setName, VMODE, globalToSend, unitGlobal, pack, unpack };
export const MODEL_ID = [0x00, 0x01, 0x19]; // Owner's Manual p.89; the templates of Korg's XL+ Sound Editor
export const PCM_NAMES = PCM_NAMES_XL_PLUS;
// the PROGRAM GENRE dial (Program List p.96-97; the Sound Editor's *ProgramGenre)
export const GENRES = ["70'S VINTAGE", 'ROCK', 'POP', 'HIPHOP', 'DANCE', 'DUBSTEP', 'ELECTRONICA', 'FAVORITE'];
export const msg = xlMessages(MODEL_ID).msg;

// ------------------------------------------------------------------ program: the XL program
// Korg's two Sound Editors have the same program parameter tables (byte, bits, range, value list) and the XL+ one
// imports XL programs byte for byte; the XL+ factory programs are XL programs (60 of the 128 equal to XL factory
// programs byte for byte). The help texts say which behaviour comes from the XL OS.
const plusText = (h) => h
  .replace(/OS 1\.04/g, 'XL OS 1.04')
  .replace(/\bthe OS\b/g, 'the XL OS')
  .replace(/\bThe OS\b/g, 'The XL OS')
  .replace(/Owner's Manual p\. 36/g, "Owner's Manual: OSC1")
  .replace(/the unit starts them/g, 'the XL starts them');
const PCM_HELP = 'Wave Select of OSC1 wave PCM/DWGS (Control 2 on the panel): the microKORG XL+ waves (Owner\'s Manual p. 39). Waves 1-28 differ from the microKORG XL ones.';
export const PROGRAM = XL_PROGRAM.map((p) => {
  const q = { ...p };
  if (q.help) q.help = plusText(q.help);
  if (p.rec === 58) Object.assign(q, { options: pcmOptions(PCM_NAMES), help: PCM_HELP });
  return q;
});

// ------------------------------------------------------------------ global: the XL global and Auto Power Off
const GHELP = {
  g2: 'Byte 2 bits 0-1: Audio In Thru in Korg\'s XL+ Sound Editor. No GLOBAL page on the unit; on the microKORG XL this byte does nothing (the THRU of SHIFT + VOCODER is not saved there).',
  g5: 'With ON the microKORG XL+ refuses program writes and dumps (22 / 24). Set it on the unit: the XL OS keeps its own setting on a global dump.',
  g8: 'The global MIDI channel, also the channel of the SysEx messages. Set it on the unit: the XL OS keeps its own channel on a global dump (all of byte 4).',
  g9: 'Which port takes and sends MIDI. Set it on the unit: the XL OS keeps its own routing on a global dump (with USB only it ignores MIDI IN).',
  g18: 'With DISABLE the microKORG XL+ ignores SysEx: the editor could not read or write it then. Set it on the unit: the XL OS keeps its own setting on a global dump.',
};
const AUTO_POWER_OFF = {
  key: 'gApo', offset: 99, shift: 0, bits: 1, min: 0, max: 1, label: 'Auto Power Off', group: 'Global', section: 'global',
  options: [[0, 'DISABLE'], [1, '4 HOURS']],
  help: 'A.PWR.OFF (GLOBAL page): 4 HOURS turns the unit off after about 4 hours without use (Owner\'s Manual p. 11, 58). Byte 99 bit 0 (Korg\'s XL+ Sound Editor).',
};
export const GLOBAL = XL_GLOBAL.flatMap((p) => {
  const q = GHELP[p.key] ? { ...p, help: GHELP[p.key] } : p;
  if (p.key === 'g2') return [{ ...q, label: 'Audio In Thru', min: 0, max: 1, options: [[0, 'Off'], [1, 'Ext 1+2']], format: undefined }];
  if (p.key === 'g7') return [q, AUTO_POWER_OFF]; // the GLOBAL page ends with A.PWR.OFF
  return [q];
});
/** The default global of Korg's XL+ Sound Editor: the XL factory global with Auto Power Off 4 HOURS (the factory
 *  setting, Owner's Manual p.11) and byte 97 FFh (a dummy byte). */
export function initGlobal() {
  const g = xlInitGlobal();
  g[97] = 0xff;
  g[99] = 1;
  return g;
}

// ------------------------------------------------------------------ the device
const XLP = xlDevice({
  name: 'microKORG XL+', deviceId: 'korg-microkorg-xl-plus', id: MODEL_ID,
  // identity reply: family 19 01 (the XL+ Sound Editor wants family code 99h), member not checked; the simulator
  // answers 1.01 (no XL+ OS is published: its version is not known)
  family: [0x19, 0x01], member: null, version: [0x01, 0x00, 0x01, 0x00],
  program: PROGRAM, global: GLOBAL, genres: GENRES, initGlobal,
  unitSetup: [
    { name: 'SYS EX', value: 'ENABLE', where: 'Full Edit mode, MIDI FLT page', need: 'everything this editor reads and sends.', required: true },
    { name: 'ROUTING', value: 'not USB only', where: 'Full Edit mode, ROUTING page', need: 'any answer: with USB only the unit ignores its MIDI IN.', required: true, when: 'on the MIDI sockets' },
    { name: 'PROTECT', value: 'OFF', where: 'Full Edit mode, GLOBAL page', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits the microKORG XL+ programs (both timbres, vocoder, both master effects, arpeggio) and the global settings with Auto Power Off, the CC map and user scale. Read from and sent to the unit (each change sends one parameter), Store into the 128 programs. The microKORG XL editor under the XL+ model ID, from the XL+ Owner\'s Manual and Korg\'s XL+ Sound Editor; checked against the XL OS in an emulator, not on an XL+.',
});
export default XLP.def;

export const _test = { isOwn: XLP.isOwn, fn: XLP.fn, progNo: XLP.progNo, dumpData: XLP.dumpData, paramMessages: XLP.paramMessages };
