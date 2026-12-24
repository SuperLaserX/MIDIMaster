// Korg DDD-5 (1987): drum machine with 14 instrument keys on 7 pads, 29 built-in instruments and two ROM card slots; 100
// patterns, 24 songs, 8 combinations, 6 instrument settings. From its own program (27C512, uPD7810), run in an emulator
// (tools/korg/ddd/board.mjs, check.mjs); docs/devices/korg-ddd5.md. The editor is korg-ddd-def.js.
//
// No manual was at hand: the names of its keys here are those its display gives the pages they open.
import { dddDef } from './korg-ddd-def.js';
import { TABLES } from './korg-ddd-model.js';

// Our own start: one instrument of each kind on the keys, in the middle, MONO. (The unit's own start values are its
// maker's: the editor reads them from the unit.)
const START = { A: 0, B: 3, C: 7, D: 8, E: 6, F: 19, G: 10, H: 12, I: 13, J: 14, K: 9, L: 22, M: 24, N: 25 };
const GM_WORDS = {
  'BASS 1': 'bass drum', 'BASS 2': 'bass drum', 'BASS 3': 'bass drum', 'SNARE 1': 'snare', 'SNARE 2': 'snare', 'SNARE 3': 'snare', 'CL HIHAT': 'closed hi-hat', 'OP HIHAT': 'open hi-hat',
  STICK: 'side stick', 'HI TOM': 'high tom', 'MID TOM': 'mid tom', 'LO TOM': 'low tom', 'HI CONGA': 'high conga', 'LO CONGA': 'low conga', 'MU CONGA': 'mute conga',
  'HI BONGO': 'high bongo', 'LO BONGO': 'low bongo', TAMBRNE: 'tambourine', 'THM BASS': '', 'PUL BASS': '',
};
// the same kind of drum as the DDD-1's key of this letter (the demo's patterns)
const DEMO_KEYS = { H: 'A', I: 'B', K: 'C', L: 'D', F: 'F', A: 'H', B: 'I', C: 'J', E: 'G', J: 'E', N: 'N' };
const T = {
  ...TABLES.ddd5, family: 'korg-ddd5',
  initSet() {
    const d = new Uint8Array(this.L.setSize);
    [...this.keys].forEach((c, i) => { if (c !== ' ') d.set([START[c], 64, 15, 0xf3, 0x10], this.L.entry * i); });
    // the two entries without a key, as the unit's own program sets them: the first is the metronome's voice (RIMSHOT)
    d.set([6, 0, 0, 0xf3, 0x30], this.L.entry * 4); d.set([0, 0, 15, 0xff, 0x30], this.L.entry * 12);
    return d;
  },
  gmName: (n) => GM_WORDS[n] ?? n,
  demoKey: (c) => DEMO_KEYS[c] ?? c,
};

const SYSTEM = 'Fifth mode key (shows CLOCK)';
export default dddDef(T, {
  page: 'the fifth mode key (shows CLOCK), then f8 until *MIDI* shows',
  clock: 'fifth mode key, f1',
  beforeSend: 'Do not press a key on the unit until it is read back.',
  ifDifferent: 'Send again. If it stays different,',
  sections: 'The patterns the song plays after CHANGE OPERATION (PRESET). RHYTHM repeats, FILL-IN plays for the rest of a bar, ENDING plays once and stops. The fill-in key is the key that adds flams to a recording. When it starts the unit, INTRO plays first. On the unit: SONG CREATE, -1 before PART01.',
  combis: 'A combination plays sections of several songs, each with the instrument setting of its song. The fill-in key plays Fa during Ra, and Fb during Rb. Press it again during the fill-in to go on with the other rhythm. The unit shows combinations only after CHANGE OPERATION (PRESET), as numbers 41 to 48.',
  unitSetup: [
    { name: 'Page DATA TRANSFER, *MIDI*', value: 'shown', required: true, where: `${SYSTEM}, then f8 until *MIDI* shows`, need: 'reading and sending its memory.', more: 'The unit takes and sends system exclusive only while this page shows. It stays on the page after a transfer.' },
    { name: 'MIDI RECEIVE, NOTE', value: 'AVAILABLE', where: `${SYSTEM}, f2`, need: 'playing its keys from the editor.', more: 'Press f2 again for OMNI MODE, CHANNEL and INST NOTE. Set OMNI MODE to ON, or CHANNEL to the channel selected here.' },
    { name: 'MIDI RECEIVE, INST NOTE', value: 'as after a reset', where: `${SYSTEM}, f2, f2, f2, f2`, need: 'playing the right key from the editor.', more: 'The unit does not send these notes. After a reset: A 36, B 38, C 42, D 46, E 56, F 39, G 37. H 48, I 45, J 41, K 49, L 51, M 57, N 69.' },
    { name: 'CLOCK', value: 'MIDI', where: `${SYSTEM}, f1`, need: 'the tempo of the editor when the unit plays.' },
  ],
  midiNotes: [
    'Notes play the instrument keys by INST NOTE (MIDI RECEIVE). The editor uses the notes a reset gives. They are on the Connect page.',
    'Program change 0-5 selects the instrument setting while SET SELECT shows. Song select 0-23 selects a song while SONG SELECT shows, or after CHANGE OPERATION. No message selects a combination. It takes Start, Stop, Continue and the clock only with CLOCK at MIDI.',
    'Its keys send notes with MIDI TRANSMIT, NOTE at AVAILABLE, each on its own channel (INST CH).',
    'Not in its memory dump, and set on the unit only: clock, MIDI receive and transmit, metronome. ROM card sounds do not travel over MIDI.',
  ],
});
