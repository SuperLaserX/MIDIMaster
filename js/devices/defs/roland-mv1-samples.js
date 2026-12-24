// The MV-1's Samples page: its SD card's sample folder, with the limits and panel steps of its manual. No sound goes over MIDI:
// the card is seen by the computer while the MV-1 is in STORAGE MODE, or in a card reader. Tools: js/core/sample/.

import { samplesPage } from '../../core/sample/page.js';
import { both } from '../../core/sample/convert.js';
import { wavBytes } from '../../core/sample/file.js';
import { readBankList } from './zencore-sample-bank.js';

// Manual, "Main specifications": user samples WAV 32-96 kHz, 16 / 24-bit; looper samples WAV 44.1 kHz, 16 / 24 / 32-bit, 32-bit float; mono, stereo
const TONES = {
  key: 'tones', label: 'Tones, kits, vocals', rates: { min: 32000, max: 96000 }, choices: [32000, 44100, 48000, 88200, 96000], bits: [16, 24], float: false, channels: 2,
  limit: { seconds: 720, per: 'channel', rate: 44100, text: '12:00 mono' },
};
const LOOPER = {
  key: 'looper', label: 'Looper', rates: { min: 44100, max: 44100 }, choices: [44100], bits: [16, 24, 32], float: true, channels: 2,
  limit: { seconds: 60, per: 'length', text: 'about 1:00' },
};
const BOTH = both(TONES, LOOPER, { key: 'both', label: 'Both' });

export const NAME = {
  length: 16, chars: (c) => c >= 32 && c < 127 && !'"*/:<>?\\|'.includes(String.fromCharCode(c)),
  help: 'Up to 16 characters, as many as the MV-1 keeps of a sample\'s name: letters, digits and the signs a file name can have',
};

const CLIP = ['Press [SEQ], then [SECTION SELECT].'];
const BROWSE = ['Press the [VALUE] dial: the BROWSER screen appears.', 'Turn the [VALUE] dial to WAVE FILE and press it.', 'Turn the dial to the sample and press it. Folders start with "F:"; pressing the dial opens one. [LOAD] plays the sample first.'];
export const GUIDE = [
  { title: 'Load a sample into a looper clip', steps: ['INST 1 or INST 2 has to be a looper track. To make it one: hold [CLEAR] and press [INST 1] or [INST 2], select OK, then looper. This deletes the track and its clips.', ...CLIP, 'Press [INST 1] or [INST 2].', 'Press an unlit pad [1]-[16]: an empty clip. A clip that holds a sample takes no other; delete the clip first.', ...BROWSE], note: 'Looper samples are 44.1 kHz.' },
  { title: 'Load a sample into a tone', steps: ['Select the clip whose tone should play the sample: [SEQ], [SECTION SELECT], the track button, a pad.', ...BROWSE], note: 'Tracks of the type "tone".' },
  { title: 'Load a sample onto a drum pad', steps: ['Select a clip of a drum kit track: [SEQ], [SECTION SELECT], the track button, a pad.', 'Press [NOTE], then the pad of the drum instrument.', ...BROWSE] },
  { title: 'Load a sample as a vocal take', steps: ['Press [SONG], then [VOCAL].', 'Press an unlit pad [1]-[16]: "[REC] RecStandby" appears. A recorded take is not replaced; delete it first.', ...BROWSE] },
  { title: 'See and free the memory', steps: ['Hold [SHIFT] and press [SYSTEM]: the UTILITY screen appears.', 'MEMORY INFO: U.SmplUsage is the memory of tones, drum kits and vocal takes, LooperUsage the looper\'s, Fragment how scattered it is.', 'SAMPLE DELETE removes samples from a project. Looper samples go by deleting their clip.', 'LOOPER OPTIMIZE joins the looper\'s free memory.'] },
];
export const OPEN = ['Save the project: nothing else works in STORAGE MODE. Then unplug the USB cable from the MV-1, which has to run on its AC adaptor.', 'Hold [SHIFT] and press [SYSTEM]: the UTILITY screen appears.', 'Turn the [VALUE] dial to STORAGE MODE and press it. "PLEASE CONNECT USB CABLE" appears.', 'Plug in the USB cable. The card appears on this computer as a drive.', 'Press "Open the card..." here and select that drive.'];
export const CLOSE = ['Eject the drive safely on this computer.', 'Unplug the USB cable: the MV-1 returns to normal operation.', 'Plug the cable in again to use MIDI.'];

/** Sounds of our own for demo mode. */
export function demoFiles() {
  const make = (rate, s, fn, ch = 1) => Array.from({ length: ch }, (_, c) => Float32Array.from({ length: Math.round(rate * s) }, (_x, i) => fn(i / rate, c)));
  let seed = 7; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  const kick = (t) => (t < 0 ? 0 : Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9)); const hat = (t) => (t < 0 ? 0 : noise() * Math.exp(-t * 60) * 0.4); const snare = (t) => (t < 0 ? 0 : (noise() * 0.5 + Math.sin(2 * Math.PI * 190 * t) * 0.4) * Math.exp(-t * 18));
  const beat = (t) => { const b = t / 0.25; const k = b % 8; return 0.8 * (kick((k % 4) * 0.25) + (k >= 2 ? snare(((k - 2) % 4) * 0.25) : 0) * 0.8 + hat((b % 1) * 0.25)); };
  const file = (channels, rate, bits, float) => wavBytes({ channels, rate, bits, float });
  return {
    'Drums/Kick deep.wav': file(make(44100, 0.6, kick), 44100, 16), 'Drums/Snare.wav': file(make(48000, 0.4, snare), 48000, 24), 'Drums/Hat old.wav': file(make(22050, 0.15, hat), 22050, 16),
    'Loops/Beat 120.wav': file(make(44100, 2, beat, 2), 44100, 16), 'Loops/Chord.wav': file(make(96000, 1.5, (t, c) => 0.25 * [220, 277.2, 329.6].reduce((s, f) => s + Math.sin(2 * Math.PI * (f + c * 0.7) * t), 0) * Math.exp(-t), 2), 96000, 32, true),
  };
}

export const mv1SamplesPage = samplesPage({
  key: 'samplecard', label: 'Samples', model: 'MV-1', path: ['ROLAND', 'MV', 'SAMPLE'], pickerId: 'mv1-samples',
  uses: [TONES, LOOPER], kinds: [['both', 'Looper and tones', BOTH], ['tones', 'Tones, drum kits, vocal takes', TONES], ['looper', 'Looper only', LOOPER]],
  name: NAME, backup: 'MIDIMaster backup', keep: ['EXPORT'],
  bank: { match: /\.svz$/i, read: readBankList, note: 'The names in this bank. Its sound is stored scrambled, so it is not played or taken out here, and the bank is never changed. On the MV-1: WAVE FILE, then this bank, then the sample.' },
  pack: { match: /\.(exz|sdz)$/i, note: 'Licensed pack: not opened' },
  open: OPEN, close: CLOSE,
  openNote: 'A card reader works as well, and so does a copy of the card. No sound can be sent over MIDI. Only the folder ROLAND/MV/SAMPLE is used: projects, clips and sounds are never touched. If the browser refuses the drive itself, select its ROLAND folder. Samples can also be prepared without the card and saved on this computer.',
  guide: GUIDE,
  limitsNote: 'By the manual, for empty memory: 12 minutes mono or 6 stereo at 44.1 kHz for tones, kits and vocal takes together, about 60 seconds for the looper. It does not say how stereo counts in the looper, or how other rates and 24-bit count. What a project uses now is on the MV-1: MEMORY INFO.',
  demo: demoFiles,
});
export const _test = { TONES, LOOPER, BOTH };
