// Roland MC-101: roland-mc707-common.js with four tracks. Texts and button paths from its reference manual and update notes. docs/devices/roland-mc707.md.
import { mcGroove } from './roland-mc707-common.js';

const SET = 'hold SHIFT, press FILTER: SYSTEM, MIDI tab', TRACK = 'hold SHIFT, press the TRACK SEL button';
const BROWSE = ['Press the [VALUE] dial, select WAVE FILE and press the dial.', 'Select the sample. [SOUND] plays it, the dial loads it.'];
const { def, _test } = mcGroove({
  id: 'roland-mc101', name: 'MC-101', model: 0x5e, tracks: 4,
  unitSetup: [
    { name: 'Device ID', value: '17', where: SET, need: 'reading and sending. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Sound Src', value: 'CLIP or TRACK', where: `${TRACK}, GEN tab`, need: 'hearing the sound you edit.', more: 'CLIP: each clip plays its own tone or kit. TRACK: all clips of the track play the sound of the track.' },
    { name: 'Control Channel, Control Rx', value: 'a channel no track has, ON', where: SET, need: 'selecting scenes from here.', more: 'Set the same channel on the Tracks page. For the Scatter pads, set RX Scatter to ON too.' },
    { name: 'Tx CC', value: 'ON', where: `${TRACK}, MIDI tab`, need: 'the Tracks page to follow the knobs.' },
    { name: 'Sync Src', value: 'AUTO, MIDI or USB', where: SET, need: 'Play and Stop from here.', more: 'Set RX Start Stop (MIDI IN) or RX Start USB (USB) to ON too.' },
  ],
  samples: {
    note: 'The limits are those in the manual of the MC-707.',
    open: ['Save the project. Turn the MC-101 off and unplug the USB cable.', 'Hold [PROJECT] and turn the MC-101 on.', 'Plug in the USB cable. The card appears on this computer as a drive.', 'Press "Open the card..." here and select that drive.'],
    close: ['Eject the drive safely on this computer.', 'Turn the MC-101 off, then on again.'],
    guide: [
      { title: 'Load a sample into a tone track', steps: ['Press the [TRACK SEL] button of the track, then [NOTE].', ...BROWSE] },
      { title: 'Load a sample onto a drum pad', steps: ['Press the [TRACK SEL] button of the drum track, then [NOTE].', 'Hold [SHIFT] and press the pad.', ...BROWSE] },
      { title: 'Load a sample into a looper clip', steps: ['Press the [TRACK SEL] button of the looper track, then [CLIP]. Select a clip.', ...BROWSE] },
      { title: 'Load tones from a .svz file', steps: ['Put the file into the folder ROLAND/SOUND of the card.', 'Select the tone track and press [NOTE].', 'Press the [VALUE] dial and select SOUND FILE.', 'Select the file, then the tone.'] },
    ],
  },
});
export default def;
export { _test };
