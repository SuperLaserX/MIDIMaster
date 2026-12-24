// 1010music blackbox (2019, 2024): presets of 16 pads, sequences, sections and effects on its SD card, and its settings file. Everything here
// is from its own OS (3.1.9; Cortex-M7), whose preset and settings routines were run in an emulator (tools/1010music/);
// docs/devices/1010music-blackbox.md. What it has in common with the nanobox Tangerine: 1010music-box*.js.
import * as F from './1010music-blackbox-files.js';
import * as P from './1010music-blackbox-params.js';
import * as T from './1010music-blackbox-translate.js';
import { PAGE } from './1010music-blackbox-seq.js';
import { boxDef } from './1010music-box.js';

// ---------------------------------------------------------------- demo mode: a card of the editor's own
const DEMO = [['Kick', 14000], ['Snare', 12000], ['Hat closed', 5000], ['Hat open', 20000], ['Clap', 11000], ['Tom', 18000], ['Shaker', 6000], ['Bell', 40000], ['Loop 120', 88200], ['Pad C', 176400]];
const demoWaves = () => DEMO.map(([n, frames]) => ({ path: `\\Demo\\${n}.wav`, frames }));
export function demoPreset(name = 'Demo beat', k = 0) {
  P.setWaves(demoWaves()); let d = F.newPreset(name);
  DEMO.forEach(([n], p) => P.choose(d, p, `\\Demo\\${n}.wav`));
  const put = (p, o) => { for (const [n, v] of Object.entries(o)) F.put(d, 'pad', p, n, v); };
  put(2, { chokegrp: 1, panpos: 200 }); put(3, { chokegrp: 1, panpos: 200 }); put(4, { fx2send: 300 }); put(8, { cellmode: 2 }); put(9, { cellmode: 3, midimode: 2, rootnote: 60 });
  pickSlices(d, 8, 8);
  F.writeMod(d, 'pad', 9, 3, { dest: 'dualfilcutoff', src: 'midicc', slot: 0, chan: 0, cc: 74, amount: 500 });
  F.put(d, 'song', 0, 'globtempo', 120 + 6 * k); F.put(d, 'song', 0, 'sectcount', 2); F.setSectionName(d, 0, 'Verse'); F.setSectionName(d, 1, 'Break'); F.setItem(d, 0, 0, 2); F.setItem(d, 1, 0, 1); F.setItem(d, 1, 1, 2);
  const at = (step, p, vel = 100, cond = 0) => ({ at: step * F.TICKS, note: 0, len: F.TICKS, vel, chan: 0x100 | p, cond });
  d = F.withEvents(d, 0, [...[0, 6, 8].map((s) => at(s, 0)), ...[4, 12].map((s) => at(s, 1)), ...[0, 2, 4, 6, 8, 10, 12].map((s) => at(s, 2, 70)), at(14, 3, 80), at(15, 4, 60, 50)]);
  F.put(d, 'seq', 4, 'dispmode', 1); F.put(d, 'seq', 4, 'seqpadmapdest', 9);
  return F.withEvents(d, 4, [[0, 48], [4, 51], [8, 55], [12, 58]].map(([s, n]) => ({ at: s * F.TICKS, note: n, len: 3 * F.TICKS, vel: 90, chan: 0x100, cond: 0 })));
}
function pickSlices(d, p, n) { const was = P.padOf(d); P.pick(d, 'pad', p); BOX.evenSlices(d, n); P.pick(d, 'pad', was); }

const BOX = boxDef(F.FORMAT, P.PARAMS, T, PAGE, {
  id: 'blackbox', settings: 'settings.tml',
  programNote: 'Sends this program change. The Blackbox counts the presets of its card by name, the first is 1; PGM In must be on',
  coverage: 'Presets (preset.xml on the Blackbox\'s SD card): 16 pads with every setting of their mode, modulations, slices and multisample zones, 16 sequences of four layers, sections and song, delay, reverb and EQ; and its settings file. The Blackbox sends and takes no presets over MIDI. Live over MIDI: playing pads, sequences and sections, clock, choosing presets, and the controllers a preset assigns. Not included: recording and WAV files; automation in sequences is kept, not shown.',
  unitSetup: [
    { name: 'Global In', value: 'the channel of this connection, or Omni', need: 'playing pads, sequences and sections from here.', more: 'Omni is the start value.' },
    { name: 'PGM In', value: 'On', need: 'choosing presets from the editor.', more: 'It is Off at first.' },
  ],
  midiNotes: ['Presets: folders in Presets on its SD card.', 'Live, on its Global In channel: notes 36 to 51 play the pads, 52 to 67 start sequences, 2 to 33 choose sections, 34 and 35 the section before and after. USB and the MIDI sockets take the same.'],
  sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }, { key: 'mods', label: 'Modulations' }, { key: 'slices', label: 'Slices' }, { key: 'multi', label: 'Multisample' }, { key: 'song', label: 'Song' }, { key: 'fx', label: 'Effects' }, { key: 'eq', label: 'EQ' }],
  names: [{ label: 'Section name', section: 'song', card: 'Name of the section shown', length: 31, help: 'Up to 31 letters, digits and signs', get: (d) => F.sectionName(d, P.sectionOf(d)), set: (d, t) => { F.setSectionName(d, P.sectionOf(d), t); return d; } }],
  kitColumns: [['file', 'File', 'The WAV file'], ['mode', 'Mode', 'What the pad does with its sample'], ['gaindb', 'Level', ''], ['panpos', 'Pan', ''], ['pitch', 'Pitch', 'In semitones'], ['outputbus', 'Output', ''], ['fx1send', 'FX1', 'Send to the delay'], ['fx2send', 'FX2', 'Send to the reverb'], ['chokegrp', 'Excl', 'Pads of one group cut each other off'], ['padnote', 'Note', 'The note that plays it on the Global In channel']],
  multiColumns: [{ label: 'File', params: ['File'], role: 'patch' }, { label: 'MIDI In', params: [P.shape('sample', 'midimode').label], role: 'channel' }, { label: 'Pad Note', params: ['Pad Note'] }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }],
  multiNote: 'A pad with a channel plays there at the pitch of the notes. All pads also play by their notes on the Global In channel.',
  demo: { waves: demoWaves, presets: () => ['Demo beat', 'Demo song', 'Demo take'].map((n, k) => demoPreset(n, k)) },
});
export const { demoCard, evenSlices } = BOX;
export default BOX.def;
export const _test = { ...BOX.test, demoWaves };
