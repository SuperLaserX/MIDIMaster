// The Samples page of the Akai MPX8: its sounds are WAV files in the main folder of its SD card, so the files go both ways as they are.
// What it takes was tried with its own OS in an emulator (tools/akai/check_mpx8.mjs).
import { samplesPage } from '../../core/sample/page.js';
import { NAME_CHARS, NAME_LENGTH, RATES } from './akai-mpx8-files.js';
import { _test as T16 } from './akai-mpx16-samples.js';

// exact: only these rates, nothing in between
const MPX8 = { key: 'unit', label: 'MPX8', rates: { min: 11025, max: 48000 }, exact: true, choices: [...RATES].reverse(), bits: [16], also: [8], float: false, channels: 2, even: true };
const NAME = { length: NAME_LENGTH, upper: true, gap: '', chars: (c) => NAME_CHARS.includes(String.fromCharCode(c).toUpperCase()), warn: `name over ${NAME_LENGTH} characters`, help: 'Up to 8 capital letters, digits and _ - ! # $ % & ( ) @ { } ~' };
const { demo } = T16;

export const samples = samplesPage({
  key: 'mpx8-samples', label: 'Samples', model: 'MPX8', medium: 'card', path: [], pickerId: 'mpx8-samples',
  uses: [MPX8], kinds: [['unit', 'MPX8', MPX8]], name: NAME, backup: 'MIDIMaster backup', keep: ['KITS'], replace: true,
  open: ['Put the SD card into a card reader. The MPX8 does not show its card to a computer.', 'Press "Open the card..." here and select the card itself.'],
  close: ['Eject the card safely on this computer.', 'Put it back into the MPX8.'],
  openNote: 'The MPX8 plays WAV files. No sound can be sent over MIDI. Keep the files in the main folder of the card: the MPX8 does not look into other folders. Kits find their files by name: a file with a new name is missing in the kits that use it.',
  guide: [
    { title: 'Use a sample', steps: ['Select a kit on the MPX8.', 'Hit the pad.', 'Move the cursor to LOC with SELECT and set it to CARD.', 'Move the cursor to the sample name and turn the dial.', 'Press SELECT + and VOLUME + together, then VOLUME + to save the kit.'] },
  ],
  limitsNote: 'A kit holds up to 30 MB of samples; each sample counts in whole MB. The card holds up to 512 files in its main folder. Stereo files need OS 1.1.01.', demo,
});
export const _test = { MPX8, NAME, demo };
