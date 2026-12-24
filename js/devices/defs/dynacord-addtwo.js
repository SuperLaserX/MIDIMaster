// Dynacord ADD-two (software 2.00 of 1990): a drum sampler in a rack, 16 channels a mix, three samples a drum. Read from
// its own software (68000), run in an emulator (tools/dynacord/addtwo_board.mjs); no unit was connected. The editor itself is
// dynacord-mixes.js, its bytes and messages dynacord-addtwo-data.js; docs/devices/dynacord-addtwo.md.
import * as M from './dynacord-addtwo-data.js';
import { dynacord } from './dynacord-mixes.js';

const { upTo } = M;
/** Three mixes of ours for the demo unit. */
const demo = () => ['DEMO KIT', 'DEMO LOW', 'DEMO HIGH'].map((n, i) => {
  const d = M.initMix(); M.mixName.set(d, n);
  upTo(4).forEach((c) => { M.write(d, c, 'softSample', i ? 1 + ((c + i) % 5) : c + 2); M.setDrumName(d, c, `${n.slice(5)} ${c + 1}`); M.write(d, c, 'pan', 5 * c - 8); M.write(d, c, 'octave', i === 1 ? -1 : i === 2 ? 1 : 0); });
  return d;
});
export default dynacord(M, {
  ids: ['dynacord-addtwo'], NAME: 'Add Two', unit: 'Dynacord ADD-two', thing: 'drum', long: 1, scan: 20, demo,
  coverage: 'Edits every setting of the 16 channels of a mix and its drums, live; tuning, MIDI, pad, pedal and curve settings, the chain, and the name, tuning and loops of samples. Reads, stores with a check and dumps the 50 mixes. Needs software 2.00. Sample contents and disks are left alone. From its own operating system; checked against that running in an emulator, never on a unit.',
  initTitle: 'Four drums on the built-in sine wave', copyToo: 'Pad, pedal, MIDI channel and keys too', leave: /\.(pad|pedal|midi|low|high|mute)$/,
  columns: { before: [{ label: 'Pad', params: ['Pad trigger'] }], after: ['Low key', 'High key', 'Volume', 'Pan', 'Mute'] },
  what: { [M.CMD.askPads]: 'request: pad settings', [M.CMD.pads]: 'pad settings' },
  times: { choose: 210, mix: 210, one: 25, all: 175, sound: 15 }, // measured 184-203, 203, 21, 170, 12
  versions: 'Its page DYNACORD ADD-two, VERSION shows it. 1.13 and 1.22 know no editor messages, only the MIDI sample dump.',
  midiNotes: [
    'Notes play the channels on their MIDI channel between Low key and High key; Controller A and B and the pedals are chosen on the Settings page.',
    'Program change 0-50 chooses mixes 00-50 (00 is a blank one); with Chain mode on it chooses a step of the chain.',
    'Samples go in and out as MIDI sample dumps while the unit shows REQUEST SAMPLE or SEND SAMPLE.',
  ],
});
