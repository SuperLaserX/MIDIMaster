// Korg DDD-1 (1986): drum machine with 14 instrument keys, 19 built-in instruments, four ROM card slots and an optional
// sampling board; 100 patterns, 10 songs, 6 instrument settings. From its own program (27C256, uPD7810), run in an
// emulator (tools/korg/ddd/board.mjs, check.mjs); docs/devices/korg-ddd1.md. The editor is korg-ddd-def.js.
import { dddDef } from './korg-ddd-def.js';
import { TABLES } from './korg-ddd-model.js';

// Our own start: every key with the instrument printed under it, in the middle, MONO. (The unit's own start values are
// its maker's: the editor reads them from the unit.)
const LEGEND = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, I: 10, J: 12, K: 13, L: 15, M: 17, N: 18 };
const GM_WORDS = { 'TOM 1': 'high tom', 'TOM 2': 'mid tom', 'TOM 3': 'low tom', TAMBRNE: 'tambourine', 'BASS 1': 'bass drum', 'BASS 2': 'bass drum', 'SNARE 1': 'snare', 'SNARE 2': 'snare', 'CL HH 1': 'closed hi-hat', 'CL HH 2': 'closed hi-hat', 'OP HH 1': 'open hi-hat', 'OP HH 2': 'open hi-hat', CLICK: '' };
const T = {
  ...TABLES.ddd1, family: 'korg-ddd1',
  initSet() {
    const d = new Uint8Array(this.L.setSize);
    [...this.keys].forEach((c, i) => { if (c !== ' ') d.set([LEGEND[c], 32, 15, 0xf3, 1, 0], this.L.entry * i); });
    for (const [at, v] of this.L.kept) d[at] = v; // (the metronome's voice: the unit sets it itself)
    return d;
  },
  gmName: (n) => GM_WORDS[n] ?? n,
};

export default dddDef(T, {
  page: 'MODE SELECT 6, FUNCTION SELECT f3',
  clock: 'MODE SELECT 5, FUNCTION SELECT f3',
  protect: 'PROTECT must be OFF.',
  beforeSend: 'PROTECT must be OFF. Do not press a key on the unit until it is read back: instrument key N (CANCEL) empties its memory.',
  ifDifferent: 'If the DDD-1 shows PROTECT ON!, set PROTECT to OFF and send again. If not,',
  unitSetup: [
    { name: 'Page DATA TRANSFER, MIDI', value: 'shown', required: true, where: 'MODE SELECT 6, FUNCTION SELECT f3', need: 'reading and sending its memory.', more: 'The unit takes and sends system exclusive only while this page shows. It stays on the page after a transfer.' },
    { name: 'PROTECT', value: 'OFF', where: 'DIP switch 4, rear panel', need: 'sending patterns, songs and instrument settings.', more: 'With PROTECT on, the unit shows PROTECT ON! and keeps its memory.' },
    { name: 'MIDI RECEIVE, NOTE', value: 'AVAILABLE', where: 'MODE SELECT 5, FUNCTION SELECT f4', need: 'playing its keys from the editor.', more: 'Press f4 again for OMNI MODE, CHANNEL and INST NOTE. Set OMNI MODE to ON, or CHANNEL to the channel selected here.' },
    { name: 'MIDI RECEIVE, INST NOTE', value: 'as after a reset', where: 'MODE SELECT 5, FUNCTION SELECT f4, f4, f4, f4', need: 'playing the right key from the editor.', more: 'The unit does not send these notes. After a reset: A 48, B 45, C 43, D 51, E 49, F 39, G 54. H 36, I 38, J 37, K 44, L 46, M 56, N 58.' },
    { name: 'CLOCK', value: 'MIDI', where: 'MODE SELECT 5, FUNCTION SELECT f3', need: 'the tempo of the editor when the unit plays.' },
  ],
  midiNotes: [
    'Notes 25-71 play the instrument keys by INST NOTE (MIDI RECEIVE). The editor uses the notes a reset gives. They are on the Connect page.',
    'A note played while a note 72-96 is held gets a SEQ TUNE of -12 to +12. With a note 9-24 held, it gets a SEQ DECAY of 0-15.',
    'Program change 0-5 selects the instrument setting while INST SETTING mode shows. Song select 0-9 selects a song. It takes Start, Stop and Continue with every CLOCK setting, and the clock with CLOCK at MIDI.',
    'Its keys send notes with MIDI TRANSMIT, NOTE at AVAILABLE, each on its own channel (INST CH).',
    'Not in its memory dump, and set on the unit only: metronome, trigger assign, clock, MIDI receive and transmit, sampling. ROM card sounds and samples do not travel over MIDI.',
  ],
});
