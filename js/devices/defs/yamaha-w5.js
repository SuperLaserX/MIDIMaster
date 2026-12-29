// Yamaha W5 (1994): the W7 with 76 keys instead of 61. Yamaha's one manual for both says that the controls and the operating system are the same (p. 12), so
// this is the W7's editor (yamaha-w7.js) under the W5's name. From the document alone (fromDocs): no program of a W5 was read. docs/devices/yamaha-w5.md.
import { w7Editor } from './yamaha-w7.js';

export default w7Editor('W5', {
  fromDocs: true,
  // the W7's identity codes: the same operating system by the manual, so an identity request cannot tell the two apart
  coverage: 'Edits the W5 as the W7, whose voices, memories, songs and disks it shares by Yamaha\'s one manual for both: voices with four elements, drum voices, the internal tones, the current song\'s sounds, mixer, 75 effect types and setup, the system settings, and the files of its disks. Not covered: the notes of songs over MIDI, which it does not send. Checked with the W7\'s program in an emulator, never with a W5.',
});
