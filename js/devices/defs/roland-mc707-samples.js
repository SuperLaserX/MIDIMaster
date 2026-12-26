// The Samples page of the MC-707 and MC-101: the sample folder of their SD card, with the limits of the MC-707's reference
// manual. No sound goes over MIDI: the card is seen by the computer in STORAGE MODE, or in a card reader. Tools: js/core/sample/.

import { samplesPage } from '../../core/sample/page.js';
import { demoFiles, NAME } from './roland-mv1-samples.js';

// Reference manual, "Error messages": WAV 32-96 kHz, 16 and 24-bit, mono and stereo; at most 500 user samples in a project; a looper clip takes 1 to 60 seconds
const WAV = { rates: { min: 32000, max: 96000 }, choices: [32000, 44100, 48000, 88200, 96000], bits: [16, 24], float: false, channels: 2 };
const TONES = { key: 'tones', label: 'Tones, kits', ...WAV };
const LOOPER = { key: 'looper', label: 'Looper', ...WAV };
export const LIMITS = 'By the manual of the MC-707: WAV files of 32 to 96 kHz, 16 or 24-bit, mono or stereo. A project holds up to 500 user samples. A looper clip takes 1 to 60 seconds.';

export const mcSamplesPage = ({ name, samples }) => samplesPage({
  key: 'samplecard', label: 'Samples', model: name, path: ['ROLAND', 'GROOVEBOX', 'SAMPLE'], pickerId: `${name.toLowerCase().replace(/[^a-z0-9]/g, '')}-samples`,
  uses: [TONES, LOOPER], kinds: [['tones', 'Tones, drum kits, looper', TONES]],
  name: { ...NAME, help: 'Up to 16 characters: letters, digits and the signs a file name can have' }, backup: 'MIDIMaster backup', keep: ['EXPORT'],
  open: samples.open, close: samples.close,
  openNote: `A card reader works as well, and so does a copy of the card. No sound can be sent over MIDI. Only the folder ROLAND/GROOVEBOX/SAMPLE is used: projects and clips are never touched.${samples.note ? ` ${samples.note}` : ''} If the browser refuses the drive itself, select its ROLAND folder.`,
  guide: samples.guide, limitsNote: LIMITS, demo: demoFiles,
});
