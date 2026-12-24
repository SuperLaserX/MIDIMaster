// Ensoniq EPS-16 PLUS: wavesamples, layers, instruments, pitch tables, effects (send only), the eight tracks, system and sequencer settings.
// The editor itself: ensoniq-sampler.js. Notes: docs/devices/ensoniq-eps16plus.md.
import { samplerDef } from './ensoniq-sampler.js';
import { samplerSim } from './ensoniq-sampler-sim.js';
import { samplerTranslate } from './ensoniq-sampler-translate.js';
import { CMD, parse, ERRORS } from './ensoniq-eps-protocol.js';
import P from './ensoniq-eps16plus-params.js';
import { X, fw, effects } from './ensoniq-eps16plus-effect.js';
import { withFirmware } from './firmware-presets.js';

const T = samplerTranslate({ id: 'ensoniq-eps16plus', name: 'EPS-16 PLUS', P, X });
export const { initWave, initLayer, initInstrument, initTable } = T;
const HARM = { 0x17: 'deletes a layer', 0x1a: 'deletes a wavesample', 0x1c: 'deletes an instrument', 0x06: 'asks for sample data', 0x0f: 'writes sample data', 0x40: 'presses a button' };
const KNOWN = [CMD.answer, CMD.getInstrument, CMD.getLayer, CMD.getWave, CMD.getTable, CMD.getParam, CMD.putInstrument, CMD.putLayer, CMD.putWave, CMD.putTable, CMD.putEffect, CMD.param];
/** Why a message must not go out, or null: only what the editor uses itself may. */
export function harmful(b) {
  const p = parse(b); if (!p || p.data) return null;
  if (!KNOWN.includes(p.cmd)) return HARM[p.cmd] ?? 'creates, copies or changes samples';
  // the fraction of the loop end, and effect settings that the effect chosen lacks, stop the unit
  return p.cmd === CMD.param && (p.words[3] === 0x80a || p.words[3] >> 8 === 0x0c) ? 'can stop the unit' : null;
}
export default withFirmware(samplerDef({
  name: 'EPS-16 PLUS', P, X, effects: { list: effects }, T, harmful, loads: true, openTable: true, makeTable: 'Command, Pitch, EDIT PITCH TABLE', system: { fxBus2: 1, fxBus3: 1, controllers: 1 },
  errors: { ...ERRORS, 1: 'loading a part of its OS', 2: 'no pitch table', 0x17: 'busy, or without its OS disk: put it in the drive and press Enter•Yes' },
  simulate: () => samplerSim({ P, T, effects: true, loads: true, openTable: true }),
  coverage: 'Edits every setting of the EPS-16 PLUS\'s wavesamples, layers with their key zones, pitch tables, instruments with their patches, its 13 effects (send only: the unit never sends one, and they load from your unit\'s ROM image), the tracks of the loaded instruments, system and sequencer settings. Not covered: reading effects, sample data, creating and deleting, pitch tables other than the one open on the unit, sequences, and two settings that only the panel reaches (transmit on, basechan pressure).',
  unitSetup: [
    { name: 'OS disk', value: 'in the drive', where: 'the disk the unit was started from', need: 'reading and writing sounds: the unit loads that part of its OS from it.' },
    { name: 'MIDI SYS-EX', value: 'ON', where: 'Edit, System•MIDI', need: 'everything. It is OFF at power-on.' },
    { name: 'MIDI BASE CHANNEL', value: 'the number set here', where: 'Edit, System•MIDI', need: 'everything.' },
  ],
}), fw, ['effect']);
