// Ensoniq ASR-10 and ASR-88 (OS 3.53): wavesamples, layers, instruments, the bank effect, the eight tracks, system and sequencer
// settings. The editor itself: ensoniq-sampler.js. Notes: docs/devices/ensoniq-asr10.md.
import { samplerDef } from './ensoniq-sampler.js';
import { CMD, parse, ERRORS } from './ensoniq-eps-protocol.js';
import P from './ensoniq-asr10-params.js';
import * as X from './ensoniq-asr10-effect.js';
import * as T from './ensoniq-asr10-translate.js';
import { simulate } from './ensoniq-asr10-sim.js';

export const { initWave, initLayer, initInstrument, initTable } = T;
const HARM = { 0x17: 'deletes a layer', 0x1a: 'deletes a wavesample', 0x1c: 'deletes an instrument', 0x1d: 'changes samples', 0x06: 'asks for sample data', 0x0f: 'writes sample data', 0x40: 'presses a button' };
/** Why a message must not go out, or null. */
export function harmful(b) {
  const p = parse(b); if (!p || p.data) return null;
  if (HARM[p.cmd]) return HARM[p.cmd];
  if ((p.cmd >= 0x1f && p.cmd <= 0x2f) || (p.cmd >= 0x41 && p.cmd <= 0x44)) return 'edits samples for good';
  // page 0Ch: a setting the bank effect lacks crashes the unit; the editor sends the whole effect instead
  return p.cmd === CMD.param && (p.words[3] === 0x80a || p.words[3] >> 8 === 0x0c) ? 'can stop the unit' : null;
}
export default samplerDef({
  name: 'ASR-10', P, X, T, simulate, harmful, errors: ERRORS, floppy: 3200, makeTable: 'Edit, Layer, Command, EDIT PITCH TABLE', system: { enterKey: 60 },
  coverage: 'Edits every setting of the ASR-10\'s wavesamples, layers, pitch tables, instruments, the bank effect, tracks, system and sequencer. The Disk samples page takes samples from disk images as WAV files, and back. Not covered: samples over MIDI, creating and deleting, pitch tables that no layer plays, sequences, four panel-only settings (transmit on, basechan pressure, MIDI controllers, song ATRK rec). Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'OS', value: '3.53, the last one', where: 'started from its disk', need: 'reading sounds: the older OS 1.61 did not send them in our checks.' },
    { name: 'MIDI SYS-EX', value: 'ON', where: 'Edit, System•MIDI', need: 'everything. It is OFF from the factory.' },
    { name: 'MIDI BASE CHANNEL', value: 'the number set here', where: 'Edit, System•MIDI', need: 'everything.' },
    { name: 'The page', value: 'any but a command page', where: 'Edit', need: 'answers: on a command page it is busy.' },
  ],
});
