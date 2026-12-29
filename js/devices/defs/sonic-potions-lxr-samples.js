// The Samples page of the LXR: WAV files in the folder SAMPLES of its card, which the unit copies into its own memory when told to.
// What it does with them: docs/devices/sonic-potions-lxr.md.
import { samplesPage } from '../../core/sample/page.js';
import { wavBytes } from '../../core/sample/file.js';

/** The memory for samples, and the longest one: the unit counts 65535 values of a sample. */
export const MEMORY = 499216, LONGEST = 65535, RATE = 44100;
const SECONDS = MEMORY / 2 / RATE;
const LXR = { key: 'unit', label: 'LXR', rates: { min: RATE, max: RATE }, exact: true, choices: [RATE], bits: [16], float: false, channels: 1, limit: { seconds: SECONDS, per: 'length', rate: RATE, text: `${SECONDS.toFixed(1)} s` } };
const NAME = { length: 8, upper: true, gap: '', chars: (c) => /[A-Z0-9_-]/i.test(String.fromCharCode(c)), warn: 'name over 8 characters', help: 'Up to 8 capital letters, digits, _ and -. The LXR shows the first three' };

function demo() {
  const make = (s, fn) => [Float32Array.from({ length: Math.round(RATE * s) }, (_x, i) => fn(i / RATE))];
  const kick = (t) => Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9), bell = (t) => 0.4 * (Math.sin(2 * Math.PI * 880 * t) + Math.sin(2 * Math.PI * 1318 * t)) * Math.exp(-t * 5);
  return { 'KICK.WAV': wavBytes({ channels: make(0.6, kick), rate: RATE, bits: 16 }), 'BELL.WAV': wavBytes({ channels: make(1, bell), rate: RATE, bits: 16 }) };
}
export const samples = samplesPage({
  key: 'lxr-samples', label: 'Samples', model: 'LXR', medium: 'card', path: ['SAMPLES'], pickerId: 'lxr-samples',
  uses: [LXR], kinds: [['unit', 'LXR', LXR]], name: NAME, backup: 'MIDIMaster backup', keep: [], replace: true,
  open: ['Put the SD card into a card reader.', 'Press "Open the card..." here and select the card itself.'],
  close: ['Eject the card safely on this computer.', 'Put it back into the LXR and switch the LXR on.', 'Load the samples on the LXR, as below.'],
  openNote: 'The LXR plays samples as waveforms: Sample s0 is the first file in the folder SAMPLES. No sound can be sent over MIDI.',
  guide: [
    { title: 'Load the samples', steps: ['Press the Load/Save button of the LXR.', 'Turn the first knob until the display shows Samples.', 'Press the encoder. Wait until the LXR has finished.'], note: 'The LXR replaces all samples in its memory with those on the card.' },
    { title: 'Play a sample', steps: ['Open the Kit page here, and the voice.', 'Set Waveform to Sample s0, s1 and so on.'] },
  ],
  limitsNote: `The LXR holds up to 50 samples, together ${SECONDS.toFixed(1)} seconds. One sample can be ${(LONGEST / RATE).toFixed(2)} seconds long.`, demo,
});
export const _test = { LXR, NAME, demo };
