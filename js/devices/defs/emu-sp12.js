// E-mu SP-12 (1985; Turbo: more memory): sampling drum machine. Over MIDI it plays and sends notes and clock, and
// with OS 2 and later it works a MidiDisk drive over MIDI IN and OUT ("Cassette/Disk" functions 30-39). The app is that
// drive: emu-mididisk.js (from the unit's own OS 2.6, run in an emulator; docs/devices/emu-mididisk.md).
import { midiDiskDef } from './emu-mididisk-def.js';

export default midiDiskDef('sp12', {
  coverage: 'The app is the unit\'s MidiDisk drive: the unit saves, loads, verifies and lists its sequences and sounds here. Sounds go to WAV files and back. Not covered: editing sequences. Start every function on the unit. Checked with its own OS 2.6 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Cassette/Disk functions 30-39', value: 'started on the unit', where: 'Press CASSETTE/DISK, two digits, then {enter} ENTER twice', required: true, need: 'every save and load: the unit is the master of the drive.', more: '30 format, 31 and 32 save, 33 and 35 load, 34 and 36 load one segment or sound, 37 and 38 verify, 39 catalog.' },
    { name: 'MIDI IN and MIDI OUT', value: 'both connected', where: 'Two cables between the unit and the MIDI interface', required: true, need: 'every disk function: the unit asks and the app answers.', more: 'Without an answer the unit shows "NoDisk Connected" after 0.8 s.' },
  ],
});
