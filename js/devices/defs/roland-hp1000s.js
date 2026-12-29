// Roland HP-1000S / HP-1000SL digital piano (1989): tone, chorus, and the multi timbre mode with five parts. See roland-hp1000s-common.js.
import { SWITCH, make, page } from './roland-hp1000s-common.js';

// Numbers 2 and 4 are Piano 1 too, 7 is E. Piano: the manual maps the tones of other pianos to its own.
const TONES = [[1, 'Piano 1'], [0, 'Piano 2'], [3, 'Harpsichord'], [5, 'Vibraphone'], [6, 'E. Piano']], tone = (v) => ({ 2: 1, 4: 1, 7: 6 }[v] ?? v), CHORUS = { options: [[0, 'Off'], [64, 'Chorus 1'], [127, 'Chorus 2']], near: (v) => (v < 41 ? 0 : v < 84 ? 64 : 127) };
/** The channels of the five parts; a part's reserve has the address 10H plus its channel. */
export const PARTS = [0, 10, 11, 12, 13], START = [8, 8, 4, 4, 8], MOST = 32;
const RESERVE = 'Notes kept for this part: Piano 1, Piano 2 and E. Piano take 2 a key, Harpsichord and Vibraphone 1. All five parts together: 32 at most, or the piano ignores the value';

const piano = page({
  key: 'piano', page: 'Piano', icon: '♪', label: 'Piano', unit: 'HP-1000S',
  rows: [{ key: 'tone', label: 'Tone', group: 'Sound', pc: true, options: TONES, near: tone }, { key: 'chorus', label: 'Chorus', group: 'Sound', cc: 93, ...CHORUS }, { key: 'local', label: 'Local control', group: 'Keyboard', cc: 122, ...SWITCH, help: 'Off: the keys of the piano send MIDI only' }],
});
const rows = [
  { key: 'mode', label: 'Multi timbre mode', group: 'Mode', at: 0, options: [[0, 'Off'], [127, 'On']], control: 'switch', on: 127, near: (v) => (v ? 127 : 0), help: 'On: five parts, on the channels 1, 11, 12, 13 and 14. The piano then keeps these channels' },
  ...PARTS.flatMap((ch, i) => [{ key: `p${i + 1}.tone`, label: 'Tone', group: `Part ${i + 1}, channel ${ch + 1}`, pc: true, ch, options: TONES, near: tone }, { key: `p${i + 1}.reserve`, label: 'Reserve', group: `Part ${i + 1}, channel ${ch + 1}`, at: 0x10 + ch, min: 2, max: 24, def: START[i], help: RESERVE }]),
];
const multi = page({ key: 'multi', page: 'Multi timbre', icon: '☰', label: 'Multi timbre', unit: 'HP-1000S', rows, note: 'Switch the mode on first. It then starts with the reserves 8, 8, 4, 4, 8.' });
// Mode first, then every reserve down to its lowest, so that no value on the way goes over the 32 together
const build = multi.sendAll.build;
multi.sendAll.build = (d, ctx) => { const l = build(d, ctx), res = l.filter((m) => m[0] === 0xf0 && m[6] >= 0x10), low = res.length === PARTS.length ? PARTS.flatMap((_, i) => multi.params.find((p) => p.key === `p${i + 1}.reserve`).send(2, ctx)) : []; return [...l.filter((m) => m[0] === 0xf0 && !m[6]), ...low, ...l.filter((m) => m[0] !== 0xf0 || m[6])]; };

export default make({
  name: 'HP-1000S', objects: [piano, multi], describeAt: (at) => (!at ? 'Multi timbre mode' : PARTS.includes(at - 0x10) ? `Partial reserve, part ${PARTS.indexOf(at - 0x10) + 1}` : null),
  coverage: 'Sets the tone, chorus and local control of the HP-1000S and HP-1000SL, and their multi timbre mode with the tones and reserves of its five parts. MIDI cannot ask the piano for its settings. Made from its manual, not checked on a unit.',
  unitSetup: [{ name: 'Switch on', value: 'with TRANSPOSE/MIDI held down', where: 'Switch the piano off, hold the switch, switch it on', need: 'tone and chorus changes on the piano to show here.', more: 'With PIANO 1 held down instead, the piano ignores tone and chorus messages.' }],
  midiNotes: ['The receive channel is 1 after switching on.', 'Pedals: damper 64, sostenuto 66, soft 67.', 'It plays the notes 15 to 113 and moves others by octaves.', 'The reserves count in the multi timbre mode only.'],
});
