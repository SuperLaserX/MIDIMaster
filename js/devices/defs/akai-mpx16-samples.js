// The Samples page of the Akai MPX16: its sounds are WAV files in the main folder of its SD card, so the files go both ways as they
// are. What it takes was tried with its own OS in an emulator (tools/akai/check_mpx16.py).
import { samplesPage } from '../../core/sample/page.js';
import { wavBytes } from '../../core/sample/file.js';
import { NAME_CHARS, NAME_LENGTH, RATES } from './akai-mpx16-files.js';

// exact: only these rates, nothing in between
const MPX16 = { key: 'unit', label: 'MPX16', rates: { min: 11025, max: 48000 }, exact: true, choices: [...RATES].reverse(), bits: [16], also: [8], float: false, channels: 2, even: true };
const NAME = { length: NAME_LENGTH, upper: true, gap: '', chars: (c) => NAME_CHARS.includes(String.fromCharCode(c).toUpperCase()), warn: `name over ${NAME_LENGTH} characters`, help: 'Up to 8 capital letters, digits and _ - ! # $ % & ( ) @ { } ~' };

function demo() {
  const make = (rate, s, fn, ch = 1) => Array.from({ length: ch }, () => Float32Array.from({ length: Math.round(rate * s) }, (_x, i) => fn(i / rate)));
  const kick = (t) => Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9), bell = (t) => 0.4 * (Math.sin(2 * Math.PI * 880 * t) + Math.sin(2 * Math.PI * 1318 * t)) * Math.exp(-t * 5);
  return { 'DEMOKICK.WAV': wavBytes({ channels: make(44100, 0.6, kick), rate: 44100, bits: 16 }), 'DEMOBELL.WAV': wavBytes({ channels: make(22050, 1, bell, 2), rate: 22050, bits: 16 }), 'Wide bell.wav': wavBytes({ channels: make(96000, 0.5, bell, 2), rate: 96000, bits: 24 }) };
}
export const samples = samplesPage({
  key: 'mpx16-samples', label: 'Samples', model: 'MPX16', medium: 'card', path: [], pickerId: 'mpx16-samples',
  uses: [MPX16], kinds: [['unit', 'MPX16', MPX16]], name: NAME, backup: 'MIDIMaster backup', keep: ['KITS'], replace: true,
  open: ['Put the SD card into a card reader. Or hold MAIN while you switch the MPX16 on, with USB connected: it is then a card reader.', 'Press "Open the card..." here and select the card itself.'],
  close: ['Eject the card safely on this computer.', 'Put it back into the MPX16. To leave the card reader mode, switch the MPX16 off and on.'],
  openNote: 'The MPX16 plays WAV files. No sound can be sent over MIDI. Keep the files in the main folder of the card: the MPX16 does not look into other folders. Kits find their files by name: a file with a new name is missing in the kits that use it.',
  guide: [
    { title: 'Use a sample', steps: ['Select a kit on the MPX16.', 'Hit the pad.', 'Move the cursor to LOC with SELECT and set it to CARD.', 'Move the cursor to the sound and turn the dial.', 'Press both SELECT buttons to save the kit: Overwrite or Copy.'] },
    { title: 'Record a sample', steps: ['Press the Record Sample button.', 'Set the source and the threshold, then start.', 'The MPX16 saves the recording as a WAV file on the card.'] },
  ],
  limitsNote: 'A kit holds up to 48 MB of samples; each sample counts in whole MB. The card holds up to 512 files in its main folder.', demo,
});
export const _test = { MPX16, NAME, demo };
