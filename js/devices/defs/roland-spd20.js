// Roland SPD-20 Total Percussion Pad (1998): 99 patches of 32 sounds (8 pads and 4 external pads with rims, two banks), triggers and system. From its owner's
// manual alone (docs/devices/roland-spd-20.md); nothing ran in an emulator or on hardware. Pages: roland-spd-total.js; settings: roland-spd-total-model.js.
import { spdModel, threshold, one, options, upTo, from1, ONOFF } from './roland-spd-total-model.js';
import { spdUnit } from './roland-spd-total.js';
import { LISTS } from './roland-spd20-data.js';
import { from11 } from './roland-spd-total-pair.js';

const EXT = [[0x03, 9], [0x0c, 9], [0x15, 8], [0x1d, 8]], again = 'The SPD-20 sets its own values for the type below: read the page again after a change';
const ext = ([at, n], i) => [
  ['Trigger type', { options: options('Pd5|Pd7|Pd9|100 PD-100|120 PD-120|P1 other pad 1|P2 other pad 2|Kd7|K1 other kick pad 1|K2 other kick pad 2|KiK kick drum|Snr snare drum|toM tom|FLr floor tom'), help: `The pad or trigger connected here. ${again}` }],
  ['Sensitivity', from1(16)], ['Threshold', threshold], ['Velocity curve', { options: options('-2|-1|0|+1|+2'), help: 'Set the sensitivity first' }],
  ['Scan time', { min: 0, max: 30, format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(parseFloat(t) * 10), help: 'How long the signal is measured' }],
  ['Retrigger cancel', { ...from1(16), help: 'Against a second note while the head still moves' }], ['Mask time', { options: upTo(17).map((v) => [v, `${4 * v} ms`]), help: 'No second hit in this time' }],
  ['Crosstalk cancel', { options: options('oFF|30|40|50|60|70|80'), help: 'Against notes from a hit on another pad of the same stand' }], ['Rim sensitivity', { options: [[0, 'oFF'], ...upTo(15).map((v) => [v + 1, String(v + 1)])], help: 'For the PD-120 only' }],
].slice(0, n).map(([label, more], k) => one(`e${i}.${k}`, label, at + k, `Trigger input ${i + 1}`, 'x', more));

export const P = spdModel({
  name: 'SPD-20', model: [0x00, 0x0d], patches: 99, lists: LISTS, split: 7, mute: true, alternate: true, chain: 128,
  channels: [...upTo(16).map((i) => [i, `CH ${i + 1}`]), [16, 'oFF'], ...upTo(16).map((i) => [17 + i, `P${i + 1}`]), [33, 'S-S start, stop'], [34, 'C-S continue, stop'], [35, 'toP to the top']],
  channelHelp: 'P1-P16: a hit sends the program change on this channel, no note. S-S, C-S, toP: a hit controls a sequencer',
  pedalCc: one('c8', 'Pedal control change', 8, 'Hi-hat pedal', 'patch', { options: options('oFF|1 modulation|4 foot|10 pan|11 expression|16 general 1|17 general 2|64 hold'), help: 'Sent by the pedal, and taken as its position' }),
  system: [
    one('x0', 'Patch expand', 0, 'Patches', 'x', { options: ONOFF, help: 'ON: the sounds of patches 96-99 answer to notes as well' }),
    one('x1', 'Sensitivity', 1, 'Pads', 'x', { ...from1(16), help: 'For the eight pads' }), one('x2', 'Threshold', 2, 'Pads', 'x', threshold), ...EXT.flatMap(ext),
  ],
  systemFirst: [0, 7, 3, ...[1, 1, 7].flatMap((t, i) => [t, 7, 3, 2, 10, 2, 2, 0, ...(i < 2 ? [8] : [])]), 1, 7, 3, 2, 10, 2, 2, 0],
  notes: 'b09 b01 S80 S35 d01 S46 t22 h06 t22 h10 t22 h08 t21 t21 C01 t21 C15 C05 C16 L27 C09 L14 C02 L33 C17 L03 L04 L09 L11 L12 L30 L31 L34 L35 L39 L23 L64 L65 L21 L22 L19 o07 o07 L43 L45 o03 o04',
});
const { def, U } = spdUnit(P, {
  id: 'roland-spd-20', sister: { id: 'roland-spd-11', size: 552, convert: from11 },
  coverage: 'Edits the SPD-20\'s 99 patches (sounds, effect, pedal, MIDI), its triggers and its system as you change them. The patch chains are only saved and sent back. Built from its manual, not checked on a unit.',
  systemNote: 'One for the whole SPD-20. Changes go into it at once. The basic channel is set on the unit.',
  unitSetup: [
    { name: 'BASIC CH', value: '10', where: 'EDIT, SELECT to SYSTEM', need: 'reading and storing.', required: true, more: 'Another channel works too: set it on the Connect page. It is the device number of the SPD-20 as well.' },
  ],
  midiNotes: [
    'A note on the basic channel plays the pad that has this note. With Layer ON, only bank A answers.',
    'Program changes 1-99 select a patch while the SPD-20 is in Play mode.',
    'If the SPD-20 does not answer, record its own dump: EDIT, SYSTEM, BULK DUMP, ALL, then ALL/ENTER.',
    'It has no edit buffer: what is changed here is changed in its memory.',
    'It also takes patches of an SPD-11.',
  ],
});
export { def };
export default def;
export const _test = { U };
