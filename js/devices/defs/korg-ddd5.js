// Korg DDD-5 (1987): drum machine with 14 instrument keys on 7 pads, 29 built-in instruments and two ROM card slots; 100
// patterns, 24 songs, 8 combinations, 6 instrument settings. From its own program (27C512, uPD7810), run in an emulator
// (tools/korg/ddd/board.mjs, check.mjs); docs/devices/korg-ddd5.md. The editor is korg-ddd-def.js.
//
// The key names are those of its owner's manual (programmable front panel; the preset panel names some keys differently).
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

const SYSTEM = 'MODE key 5';
export default dddDef(T, {
  page: 'MODE key 5 (SYSTEM FUNCTION), then f-8 until *MIDI* shows',
  clock: 'MODE key 5, f-1',
  beforeSend: 'Do not press a key on the unit until it is read back: TAP TEMPO/CANCEL empties its memory.',
  ifDifferent: 'Send again. If it stays different,',
  sections: 'The four patterns of the preset song: the unit plays them in PRESET mode (MODE key 5, f-7 OPERATION). START plays RHYTHM, which repeats. The INTRO/FILL-IN key starts with INTRO, and plays FILL-IN for the rest of a bar while the unit plays. The ENDING key plays ENDING once, then the unit stops. On the unit: SONG CREATE, -1 before PART01.',
  combis: 'A combination plays sections of several songs, each with the instrument setting of its song. The INTRO/FILL-IN key plays Fa during Ra, and Fb during Rb. Press it again during the fill-in to go on with the other rhythm. The unit shows combinations only in PRESET mode (PRESET key 4, then A to H), as C41 to C48.',
  unitSetup: [
    { name: 'Page DATA TRANSFER, *MIDI*', value: 'shown', required: true, where: `${SYSTEM}, then f-8 until *MIDI* shows`, need: 'reading and sending its memory.', more: 'The unit takes and sends system exclusive only while this page shows. With the preset front panel: PRESET key 5 (FUNCTION), then H until *MIDI* shows.' },
    { name: 'MIDI RECEIVE, NOTE', value: 'AVAILABLE', where: `${SYSTEM}, f-2`, need: 'playing its keys from the editor.', more: 'Press f-2 again for OMNI MODE, CHANNEL and INST NOTE. Set OMNI MODE to ON, or CHANNEL to the channel selected here.' },
    { name: 'MIDI RECEIVE, INST NOTE', value: 'as after a reset', where: `${SYSTEM}, f-2, f-2, f-2, f-2`, need: 'playing the right key from the editor.', more: 'The unit does not send these notes. After a reset: A 36, B 38, C 42, D 46, E 56, F 39, G 37. H 48, I 45, J 41, K 49, L 51, M 57, N 69.' },
    { name: 'CLOCK', value: 'MIDI', where: `${SYSTEM}, f-1`, need: 'the tempo of the editor when the unit plays.' },
  ],
  midiNotes: [
    'Notes 25-71 play the instrument keys by INST NOTE (MIDI RECEIVE). The editor uses the notes a reset gives. They are on the Connect page.',
    'A note played while a note 72-96 is held gets a SEQ TUNE of -12 to +12. With a note 9-24 held, it gets a SEQ DECAY of 0-15.',
    'Program change 0-5 selects the instrument setting while SET SELECT shows. Song select 0-23 selects a song while SONG SELECT shows, or in PRESET mode. No message selects a combination. It takes Start, Stop, Continue and the clock only with CLOCK at MIDI.',
    'Its keys send notes with MIDI TRANSMIT, NOTE at AVAILABLE, each on its own channel (INST CH).',
    'Not in its memory dump, and set on the unit only: clock, MIDI receive and transmit, metronome. ROM card sounds do not travel over MIDI.',
  ],
});
