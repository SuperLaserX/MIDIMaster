// Roland SPD-11 Total Percussion Pad (1992): 64 patches of 32 sounds, triggers and system. From its owner's manual alone (docs/devices/roland-spd-20.md);
// nothing ran in an emulator or on hardware. Pages: roland-spd-total.js; settings: roland-spd-total-model.js.
import { spdModel, threshold, one, upTo, from1, ONOFF } from './roland-spd-total-model.js';
import { spdUnit } from './roland-spd-total.js';
import { LISTS } from './roland-spd11-data.js';
import { from20 } from './roland-spd-total-pair.js';

const INPUTS = upTo(4).flatMap((i) => ['head', 'rim'].map((t) => `Trigger input ${i + 1} ${t}`));
export const P = spdModel({
  name: 'SPD-11', model: [0x60], patches: 64, lists: LISTS, split: 4, chain: 64,
  channels: [...upTo(16).map((i) => [i, `CH ${i + 1}`]), [16, 'oFF']], channelHelp: 'oFF: the pad plays the SPD-11 only',
  system: [
    one('x0', 'Patch expand', 0, 'Patches', 'x', { options: ONOFF, help: 'ON: the sounds of patches 61-64 answer to notes as well' }),
    one('x1', 'Scan time', 1, 'External pads', 'x', { min: 0, max: 30, format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(parseFloat(t) * 10), help: 'How long the signal is measured. One value for all external pads' }),
    one('x2', 'Sensitivity', 2, 'Pads', 'x', { ...from1(8), help: 'For the eight pads' }), one('x3', 'Threshold', 3, 'Pads', 'x', { ...from1(16), help: threshold.help }),
    ...INPUTS.flatMap((g, i) => [
      one(`e${i}.0`, 'Sensitivity', 4 + 3 * i, g, 'x', from1(16)), one(`e${i}.1`, 'Mask time', 5 + 3 * i, g, 'x', { options: upTo(32).map((v) => [v, `${4 * v} ms`]), help: 'No second hit in this time' }),
      one(`e${i}.2`, 'Threshold', 6 + 3 * i, g, 'x', { ...from1(16), help: threshold.help }),
    ]),
  ],
  systemFirst: [0, 10, 3, 3, ...upTo(8).flatMap(() => [7, 2, 3])],
  notes: 'b12 b04 S41 S28 E07 S32 t05 H01 t05 H05 t05 H03 t04 t04 C01 t04 C07 C03 C08 L17 C02 L09 C02 L21 C07 L01 L02 L04 L06 L07 L18 L19 L22 L22 L23 L15 L36 L37 L13 L14 L11 P12 P12 L24 L26 P10 P11',
});
const { def, U } = spdUnit(P, {
  id: 'roland-spd-11', sister: { id: 'roland-spd-20', size: 553, convert: from20 },
  coverage: 'Edits the SPD-11\'s 64 patches (sounds, effect, pedal, MIDI), its triggers and its system as you change them. The patch chains are only saved and sent back. Built from its manual, not checked on a unit.',
  systemNote: 'One for the whole SPD-11. Changes go into it at once. The basic channel is set on the unit.',
  unitSetup: [
    { name: 'BASIC CH', value: '10', where: 'EDIT, SELECT to SYSTEM', need: 'reading and storing.', required: true, more: 'Another channel works too: set it on the Connect page. It is the device number of the SPD-11 as well.' },
    { name: 'Edit mode', value: 'on', where: 'EDIT', need: 'reading and storing.', required: true, more: 'The SPD-11 takes data in Edit mode only. Play, which chooses a patch from the editor, needs Play mode: press EDIT again.' },
  ],
  midiNotes: [
    'A note on the basic channel plays the pad that has this note. With Layer ON, only bank A answers.',
    'Program changes 1-64 select a patch while the SPD-11 is in Play mode.',
    'If the SPD-11 does not answer, record its own dump: EDIT, SYSTEM, BULK DUMP, ALL, then ALL/ENTER.',
    'It has no edit buffer: what is changed here is changed in its memory.',
  ],
});
export { def };
export default def;
export const _test = { U };
