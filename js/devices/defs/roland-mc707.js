// Roland MC-707: roland-mc707-common.js. Texts and button paths from its reference manual and update notes. docs/devices/roland-mc707.md.
import { mcGroove } from './roland-mc707-common.js';

const SET = 'hold SHIFT, press KNOB ASSIGN: SET, MIDI tab', TRACK = 'hold SHIFT, press the SEL button of the track';
const BROWSE = ['Press [SOUND], select WAVE FILE and press [ENTER].', 'Select the sample. Select PREVIEW to hear it, IMPORT to load it, and press [ENTER].'];
const { def, _test } = mcGroove({
  id: 'roland-mc707', name: 'MC-707', model: 0x5d, tracks: 8,
  unitSetup: [
    { name: 'Device ID', value: '17', where: SET, need: 'reading and sending. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Sound Source', value: 'CLIP or TRACK', where: `${TRACK}, GENERAL tab`, need: 'hearing the sound you edit.', more: 'CLIP: each clip plays its own tone or kit. TRACK: all clips of the track play the sound of the track.' },
    { name: 'Control Channel, Control Rx', value: 'a channel no track has, ON', where: SET, need: 'selecting scenes from here.', more: 'Set the same channel on the Tracks page. For the Scatter pads, set Receive Scatter to ON too.' },
    { name: 'Tx MIDI Control Change', value: 'ON', where: `${TRACK}, MIDI tab`, need: 'the Tracks page to follow the knobs.' },
    { name: 'MIDI Sync', value: 'AUTO, MIDI or USB', where: SET, need: 'Play and Stop from here.' },
  ],
  samples: {
    open: ['Save the project: nothing else works in STORAGE MODE. Then unplug the USB cable.', 'Hold [SHIFT] and press [KNOB ASSIGN]: the UTILITY MENU appears.', 'Select STORAGE MODE and press [ENTER].', 'Plug in the USB cable. The card appears on this computer as a drive.', 'Press "Open the card..." here and select that drive.'],
    close: ['Eject the drive safely on this computer.', 'Unplug the USB cable.', 'Plug the cable in again to use MIDI.'],
    guide: [
      { title: 'Load a sample into a tone or a looper clip', steps: ['Press the [SEL] button of the track. In Clip mode, select a clip.', ...BROWSE] },
      { title: 'Load a sample onto a drum pad', steps: ['Open the DRUM INST MENU of the pad and select INST SELECT.', 'Select WAVE FILE, then the sample.'] },
      { title: 'Load tones from a .svz file', steps: ['Put the file into the folder ROLAND/SOUND of the card.', 'Select the tone track, press [SOUND] and select SOUND FILE.', 'Select the file, then the tone, and press [ENTER].'] },
    ],
  },
});
export default def;
export { _test };
