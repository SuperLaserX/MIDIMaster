// E-mu SP-1200 (1987): sampling drum machine with its own disk drive; its software starts from a diskette. The program
// in its ROM can also read an SP-12's sequences and sounds from a MidiDisk drive on MIDI IN and OUT. The app is that
// drive: emu-mididisk.js (from the ROM's own program, run in an emulator; docs/devices/emu-mididisk.md).
import { midiDiskDef } from './emu-mididisk-def.js';

export default midiDiskDef('sp1200', {
  coverage: 'The app is a MidiDisk drive: the unit\'s ROM loads an SP-12\'s sequences and sounds from it. WAV files make a sound disk. Not covered: the unit\'s own disks. Start every function on the unit. Checked with its own ROM in an emulator, not on hardware.',
  unitSetup: [
    { name: 'The ROM\'s menu', value: '2 = MidiDisk', where: '{power} Switch on holding DISK, then press 2', required: true, need: 'loading an SP-12\'s sequences or sounds from the app.', more: 'Then 1=Seqs or 2=Snds and {enter} ENTER. 3=MakeDsk writes what was loaded to a disk in the unit\'s own drive.' },
    { name: 'MIDI IN and MIDI OUT', value: 'both connected', where: 'Two cables between the unit and the MIDI interface', required: true, need: 'every load: the unit asks and the app answers.', more: 'Without an answer the unit shows "NoDisk Connected".' },
  ],
});
