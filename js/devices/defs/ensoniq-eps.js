// Ensoniq EPS and EPS-M: wavesamples, layers, instruments, pitch tables, the eight tracks, system and sequencer settings.
// The editor itself: ensoniq-sampler.js. Notes: docs/devices/ensoniq-eps.md.
import { samplerDef } from './ensoniq-sampler.js';
import { samplerSim } from './ensoniq-sampler-sim.js';
import { samplerTranslate } from './ensoniq-sampler-translate.js';
import { CMD, parse, ERRORS } from './ensoniq-eps-protocol.js';
import EPS, { epsParams } from './ensoniq-eps-params.js';

const HARM = { 0x17: 'deletes a layer', 0x1a: 'deletes a wavesample', 0x1c: 'deletes an instrument', 0x06: 'asks for sample data', 0x0f: 'writes sample data', 0x40: 'presses a button' };
const KNOWN = [CMD.answer, CMD.getInstrument, CMD.getLayer, CMD.getWave, CMD.getTable, CMD.getParam, CMD.putInstrument, CMD.putLayer, CMD.putWave, CMD.putTable, CMD.param];
const STOPS = [0x09, 0x0b, 0x13, 0x14]; // and 30-3F: numbers the OS doesn't know stop it with ERROR 137
/** Why a message must not go out, or null: only what the editor uses itself may. */
export function harmful(b) {
  const p = parse(b); if (!p || p.data) return null;
  if (!KNOWN.includes(p.cmd)) return HARM[p.cmd] ?? (STOPS.includes(p.cmd) || p.cmd >> 4 === 3 ? 'stops the unit' : 'creates, copies or changes samples');
  return p.cmd === CMD.param && p.words[3] === 0x80a ? 'can stop the unit' : null; // the fraction of the loop end
}
/** The EPS and the rack EPS-M: the same OS disk, a sound of one fits the other. */
function epsDef(name, P) {
const T = samplerTranslate({ id: 'ensoniq-eps', name, P });
return { P, T, def: samplerDef({
  name, P, X: null, T, harmful, loads: true, keep: true, openTable: true, makeTable: 'Command, Pitch, EDIT PITCH TABLE', system: { controllers: 1 },
  errors: { ...ERRORS, 1: 'loading a part of its OS', 2: 'no pitch table', 0x17: 'busy, or without its OS disk: put it in the drive and press Enter•Yes' },
  patchNote: 'The 0*, *0 and ** patches need MIDI IN MODE OMNI or POLY and MIDI CONTROLLERS ON.',
  tracksNote: 'With MIDI IN MODE MULTI track 1 is on the base channel, track 2 on the next, and on.',
  simulate: () => samplerSim({ P, T, loads: true, openTable: true }),
  coverage: `Edits every setting of the ${name}'s wavesamples, layers, pitch tables, instruments, tracks, system and sequencer settings. The Disk samples page takes samples from disk images as WAV files, and back. Not covered: samples over MIDI, creating and deleting, pitch tables not open on the unit, sequences, transmit on (panel only). Checked with its own OS in an emulator, not on hardware.`,
  unitSetup: [
    { name: 'OS disk', value: 'in the drive', where: 'the disk the unit was started from', need: 'reading and writing sounds: the unit loads that part of its OS from it.' },
    { name: 'MIDI SYS-EX', value: 'ON', where: 'Edit, MIDI', need: 'everything. It is OFF at power-on.' },
    { name: 'MIDI BASE CHANNEL', value: 'the number set here', where: 'Edit, MIDI', need: 'everything.' },
    { name: 'MIDI CONTROLLERS', value: 'ON', where: 'Edit, MIDI', need: 'the layers of the 0*, *0 and ** patches.' },
  ],
}) };
}
const eps = epsDef('EPS', EPS);
export const epsM = () => epsDef('EPS-M', epsParams({ rack: true }));
export const { initWave, initLayer, initInstrument, initTable } = eps.T;
export default eps.def;
