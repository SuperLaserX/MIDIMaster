// The Samples page of the Sonicware SmplTrek: the WAV files in SmplTrek/Pool/Audio of its card, both ways as they are.
import { samplesPage } from '../../core/sample/page.js';
import { wavBytes } from '../../core/sample/file.js';

export const UNIT = { key: 'unit', label: 'SmplTrek', rates: { min: 44100, max: 96000 }, rate: 48000, bits: [16, 24], float: false, channels: 2 };
export const PAD = { ...UNIT, key: 'pad', label: 'Pad of a kit', limit: { seconds: 5.4, per: 'mono', text: 'A pad takes 5.4 seconds, or 2.7 in stereo.' } };
export function demoWaves() {
  const make = (s, fn, ch = 1) => wavBytes({ channels: Array.from({ length: ch }, () => Float32Array.from({ length: Math.round(48000 * s) }, (_x, i) => fn(i / 48000))), rate: 48000, bits: 16 });
  let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
  return {
    'Kick.wav': make(0.5, (t) => Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9)), 'Snare.wav': make(0.3, (t) => (0.5 * noise() + 0.4 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t * 16)),
    'Closed Hat.wav': make(0.08, (t) => 0.4 * noise() * Math.exp(-t * 60)), 'Open Hat.wav': make(0.4, (t) => 0.4 * noise() * Math.exp(-t * 9)), 'Bell.wav': make(1, (t) => 0.4 * (Math.sin(2 * Math.PI * 880 * t) + Math.sin(2 * Math.PI * 1318 * t)) * Math.exp(-t * 5), 2),
  };
}
export const samples = samplesPage({
  key: 'smpltrek-samples', label: 'Samples', model: 'SmplTrek', medium: 'card', path: ['SmplTrek', 'Pool', 'Audio'], pickerId: 'smpltrek-samples',
  uses: [UNIT], kinds: [['unit', 'SmplTrek', UNIT]], name: { length: 40, chars: (c) => c >= 32 && c < 127, help: 'Letters, digits and signs that a file name can have' }, backup: 'MIDIMaster backup', keep: [], replace: true,
  open: ['Put the SD card into a card reader. Or connect USB and use SYSTEM MENU > CARD > CARD READER on the SmplTrek.', 'Press "Open the card..." here and select the card itself.'],
  close: ['Eject the card safely on this computer.', 'Put it back into the SmplTrek, or leave the card reader mode there.'],
  openNote: 'The SmplTrek plays WAV files. No sound can be sent over MIDI. Recordings of a project are on the Card page.',
  guide: [
    { title: 'Use a sample', steps: ['Open the POOL screen and select SAMPLE.', 'Open the Pool folder and select the file.', 'Press OK and select LOAD.', 'Select the track.'] },
    { title: 'Use it in a drum kit', steps: ['Open the card on the Card page here.', 'Select the sample for a pad on the Kit page.', 'Press Save to card.'] },
  ],
  limitsNote: 'WAV with 16 or 24 bits and 44.1 to 96 kHz. 16 bits and 48 kHz are best. A pad of a kit takes 5.4 seconds, or 2.7 in stereo.', demo: demoWaves,
});
