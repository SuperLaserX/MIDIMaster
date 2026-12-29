// Roland HP-3500S, HP-4000S and HP-5000S digital pianos (1988): tone, chorus, tremolo and reverb. See roland-hp1000s-common.js.
import { SWITCH, make, page } from './roland-hp1000s-common.js';

const TONES = ['Piano 1', 'Piano 2', 'Piano 3', 'Harpsichord', 'Clavi', 'Vibraphone', 'E. Piano 1', 'E. Piano 2'].map((t, i) => [i, t]);
const piano = page({
  key: 'piano', page: 'Piano', icon: '♪', label: 'Piano', unit: 'the piano',
  rows: [
    { key: 'tone', label: 'Tone', group: 'Sound', pc: true, options: TONES, help: 'The piano then sets chorus and tremolo as it remembers them for the tone', resets: (x) => x.cc === 92 || x.cc === 93 },
    { key: 'chorus', label: 'Chorus', group: 'Sound', cc: 93, ...SWITCH, help: 'The piano does not remember this for the tone' }, { key: 'tremolo', label: 'Tremolo', group: 'Sound', cc: 92, ...SWITCH, help: 'The piano does not remember this for the tone' },
    { key: 'reverb', label: 'Reverb', group: 'Reverb', at: 1, options: [[0, 'Off'], [0x16, 'Room'], [0x40, 'Stage'], [0x6a, 'Hall']], near: (v) => (!v ? 0 : v < 0x2b ? 0x16 : v < 0x55 ? 0x40 : 0x6a), help: 'The piano then sets the time that it remembers for the type', resets: (x) => x.at === 2 },
    { key: 'time', label: 'Reverb time', group: 'Reverb', at: 2, options: Array.from({ length: 8 }, (_, i) => [16 * i + 8, i === 0 ? '1 (short)' : i === 7 ? '8 (long)' : String(i + 1)]), near: (v) => (v & 0x70) + 8 },
    { key: 'local', label: 'Local control', group: 'Keyboard', cc: 122, ...SWITCH, help: 'Off: the keys of the piano send MIDI only' },
  ],
});
export default make({
  name: 'HP-3500S', objects: [piano], describeAt: (at) => ({ 1: 'Reverb type', 2: 'Reverb time' }[at] ?? null),
  coverage: 'Sets the tone, chorus, tremolo, reverb type and time, and local control of the HP-3500S, HP-4000S and HP-5000S. MIDI cannot ask the piano for its settings. Made from their manual, not checked on a unit.',
  unitSetup: [{ name: 'Switch on', value: 'with TRANSPOSE/MIDI held down', where: 'Switch the piano off, hold the switch, switch it on', need: 'reverb changes on the piano to show here.', more: 'With PIANO 1 held down instead, the piano ignores tone, chorus and tremolo messages.' }],
  midiNotes: ['The receive channel is 1 after switching on.', 'Pedals: damper 64 (values 1 to 63 are half pedal), sostenuto 66, soft 67.', 'It plays the notes 15 to 113 and moves others by octaves.'],
});
