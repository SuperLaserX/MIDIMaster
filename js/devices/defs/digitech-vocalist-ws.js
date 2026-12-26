// DigiTech Vocalist Workstation (OS 1.00 and 1.02), a vocal harmony processor with reverb: this unit's numbers for digitech-vocalist-ws-common.js.
// The editor comes from its main EPROM; the ROM inside its processor was missing. See docs/devices/digitech-vocalist-ws.md.
import { makeWorkstation } from './digitech-vocalist-ws-common.js';

export const M = makeWorkstation({
  id: 'digitech-vocalist-ws', name: 'Vocalist Workstation', product: 0x35, programsFrom: [0x24, 0x36], factory: { harmony: 338, custom: 9, vibrato: 13, scoop: 8, reverb: 7 }, demoVersion: [1, 2],
  def: {
    unitSetup: [
      { name: 'MIDI channel, System', value: 'The editor\'s MIDI channel, or omni', where: 'Utilities, MIDI, Chan', need: 'everything: SysEx and program changes use it.', required: true, more: 'New units use 1. Do not share this channel with another DigiTech unit: SysEx for that unit makes this one ignore MIDI until you press Exit.' },
      { name: 'MIDI Prog Select', value: 'receive', where: 'Utilities, MIDI, Prog', need: 'Play and Edit in the list of programs.', more: 'It is on when the unit is new.' },
    ],
    coverage: 'Edits the program that sounds, heard at once: styles, reverb, mix, eight harmonies and custom notes. Stores programs and songs, and edits the settings, controllers and maps. The unit sends its factory programs only from its own Dump page. OS 1.02. Checked with the unit\'s own OS in an emulator, where the ROM inside its processor was replaced by a model; not on hardware.',
    identity: (raw) => raw[5] === 0 && raw[6] === 0 && raw[7] === 0x10 && raw[8] === 0x24 && raw[12] < 2,
    panelDump: { text: 'press Utilities, MIDI and Dump. Go through the pages "dump all programs", "dump all songs" and "dump utility settings" and press Store on each', quiet: 20000 },
    midiNotes: [
      'SysEx F0 00 00 10 <channel - 1> 35 <command> <data> F7. Seven bytes travel as eight: the first holds their high bits.',
      '5Eh 01 asks for the edit buffer (reply 5Dh), 5Ch writes it, 60h sets one value of the sound or one setting at once. 5Bh reads the RAM (reply 5Ah). These are in no manual.',
      'The dump pages send 41h the program memory, 42h one program with everything it uses, 44h and 45h songs, 46h controllers and maps, 43h settings.',
      'The editor writes records into exact places with 41h. It leaves out messages that would write past the end of a table, because the unit does not check that.',
      'Notes on the key and harmony channel set the key, chords and CC 16 the harmony. CC 17 and 18 step through a song. A program change loads a program through the program map, a song select a song.',
    ],
  },
});
export const { def } = M;
export default def;
