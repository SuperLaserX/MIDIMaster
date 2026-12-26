// Roland MC-101: roland-mc707-common.js with four tracks. Texts from its update notes. docs/devices/roland-mc707.md.
import { mcGroove } from './roland-mc707-common.js';

const SET = 'SYSTEM SETTING, MIDI tab', TRACK = 'track settings';
const BROWSE = ['Press the [VALUE] dial: the browser menu appears.', 'Select WAVE FILE, then the sample.'];
const { def, _test } = mcGroove({
  id: 'roland-mc101', name: 'MC-101', model: 0x5e, tracks: 4,
  unitSetup: [
    { name: 'Device ID', value: '17', where: SET, need: 'reading and sending. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Sound Source', value: 'CLIP or TRACK', where: TRACK, need: 'hearing the sound you edit.', more: 'CLIP: each clip plays its own tone or kit. TRACK: all clips of the track play the sound of the track.' },
    { name: 'Control Channel, Control Rx', value: 'a channel no track has, ON', where: SET, need: 'selecting scenes from here.', more: 'Set the same channel on the Tracks page.' },
    { name: 'Tx CC', value: 'ON', where: `${TRACK}, MIDI tab`, need: 'the Tracks page to follow the knobs.' },
    { name: 'MIDI Sync', value: 'AUTO, MIDI or USB', where: SET, need: 'Play and Stop from here.' },
  ],
  samples: {
    note: 'The folder and the limits are those in the manual of the MC-707.',
    open: ['Save the project. Then unplug the USB cable.', 'Set the MC-101 to its storage mode.', 'Plug in the USB cable. The card appears on this computer as a drive.', 'Press "Open the card..." here and select that drive.'],
    close: ['Eject the drive safely on this computer.', 'Unplug the USB cable.', 'Plug the cable in again to use MIDI.'],
    guide: [
      { title: 'Load a sample into a tone track', steps: ['Select the track and press [NOTE].', ...BROWSE] },
      { title: 'Load tones from a .svz file', steps: ['Put the file into the folder ROLAND/SOUND of the card.', 'Select the tone track and press [NOTE].', 'Press the [VALUE] dial and select SOUND FILE.', 'Select the file, then the tone.'] },
    ],
  },
});
export default def;
export { _test };
