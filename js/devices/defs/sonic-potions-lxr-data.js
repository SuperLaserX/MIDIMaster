// Sonic Potions LXR (firmware 0.37): the kit's parameters as the unit's own program has them; what it shares with the LXR-02 is in
// lxr-kit.js. P 0-227 = the 228 bytes of a kit. P 1-126 are controllers 2-127, P 128-227 are NRPN 0-99.
// Where each table was found, and the licence of the firmware: docs/devices/sonic-potions-lxr.md. No code of it is used here.
import { NAME, VOICES, kitModel, numbered, nameOf } from './lxr-kit.js';

export { NAME, at, VOICES, nameOf, putName, control, CHARS, LFO_VOICE } from './lxr-kit.js';
export const COUNT = 228, SIZE = NAME + COUNT, SAMPLES = 50, DEFAULT_NOTE = 63;
/** The seven tracks and MIDI channels: the hi-hat has two. */
export const TRACKS = [...VOICES.slice(0, 5), 'Closed hat', 'Open hat'];
/** The unit's note names: 0 is C0, 63 is D#5. */
export const noteText = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12)}`;
export const NOTES = [[0, 'Any'], ...Array.from({ length: 127 }, (_x, i) => [i + 1, `${i + 1} ${noteText(i + 1)}`])];
export const WAVES = numbered(['Sine', 'Triangle', 'Saw', 'Rectangle', 'Noise', 'Cymbal', ...Array.from({ length: SAMPLES }, (_x, i) => `Sample s${i}`)]);
/** The MIDI notes of our plain kit: General MIDI's for such sounds. */
export const PLAIN_NOTES = [36, 45, 48, 38, 39, 42, 46];

export const MODEL = kitModel({
  count: COUNT, waves: WAVES, outputs: numbered(['Stereo 1', 'Stereo 2', 'L1', 'R1', 'L2', 'R2']),
  coarseHelp: 'The pitch as a MIDI note number (60 is middle C), for a step without a note of its own',
  notes: NOTES, noteHelp: 'Any: every note on the voice\'s channel plays it, at that pitch. A note: only that one plays it, always at the voice\'s own pitch',
  tail: 'nte',
  more: (add) => add(114, 'rate', 'Sample Rate', 'All voices', 'all', { help: 'Lower values take away more of the sample rate of the whole kit' }),
  sections: [{ key: 'all', label: 'All voices' }],
  init: Object.fromEntries(PLAIN_NOTES.map((n, i) => [i < 6 ? `nte${i + 1}` : 'nteo6', n])),
});
export const { TARGETS, SPAN, PARAMS, BY_KEY, BY_P, SECTIONS, GROUPS, voiceOf, overMidi, placeOf, targetLabel, initKit, messagesFor, everything, take, fromFile } = MODEL;

/** The MIDI note of each track in a kit. */
export const noteOf = (d, track) => d[BY_KEY.get(track < 6 ? `nte${track + 1}` : 'nteo6').offset];

// ---- kit files of the card: pNNN.snd. The unit takes a shorter one too (its other settings are then 0)
export const isKitFile = (name, bytes) => /\.snd$/i.test(name) && bytes?.length > NAME && bytes.length <= SIZE && bytes.slice(0, NAME).every((c) => c === 0 || (c >= 32 && c < 127));
export const kitText = (d) => nameOf(d) || 'Kit';
