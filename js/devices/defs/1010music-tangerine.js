// 1010music nanobox Tangerine (2023): presets of 8 sampler pads, 16 sequences, delay and reverb on its SD card, and its settings file.
// Everything here is from its own OS (1.2.28; Cortex-M7), whose preset and settings routines were run in an emulator (tools/1010music/);
// docs/devices/1010music-nanobox.md. Its presets are of the Blackbox's kind: what the two have in common is in 1010music-box*.js.
import { FORMAT as F } from './1010music-tangerine-files.js';
import { PARAMS as P, TRANSLATE } from './1010music-tangerine-params.js';
import { PAGE, SEQ_SETTINGS, SEQ_HIDDEN } from './1010music-tangerine-seq.js';
import { boxDef } from './1010music-box.js';

// ---------------------------------------------------------------- demo mode: a card of the editor's own
const DEMO = [['Kick', 14000], ['Snare', 12000], ['Hat closed', 5000], ['Hat open', 20000], ['Clap', 11000], ['Bell', 40000], ['Loop 120', 88200], ['Pad C', 176400]];
const demoWaves = () => DEMO.map(([n, frames]) => ({ path: `\\Demo\\${n}.wav`, frames }));
export function demoPreset(name = 'Demo beat', k = 0) {
  P.setWaves(demoWaves()); let d = F.newPreset(name);
  DEMO.forEach(([n], p) => P.choose(d, p, `\\Demo\\${n}.wav`));
  const put = (p, o) => { for (const [n, v] of Object.entries(o)) F.put(d, 'pad', p, n, v); };
  put(2, { okegrp: 1, panpos: 200 }); put(3, { okegrp: 1, panpos: 200 }); put(4, { fx2send: 300 }); put(6, { cellmode: 2, loopmode: 0 }); put(7, { midimode: 2, rootnote: 60, polymode: 2, samtrigtype: 1, envrel: 400 });
  P.pick(d, 'pad', 6); BOX.evenSlices(d, 8); P.pick(d, 'pad', 0);
  F.writeMod(d, 'pad', 7, 0, { dest: 'dualfilcutoff', src: 'midicc', slot: 0, chan: 0, cc: 74, amount: 500 });
  F.put(d, 'song', 0, 'globtempo', 120 + 6 * k);
  const at = (step, p, vel = 100, cond = 0, note = 0, len = 1) => ({ at: step * F.TICKS, note, len: len * F.TICKS, vel, chan: 0x100 | p, cond });
  return F.withEvents(d, 0, [...[0, 6, 8].map((s) => at(s, 0)), ...[4, 12].map((s) => at(s, 1)), ...[0, 2, 4, 6, 8, 10, 12].map((s) => at(s, 2, 70)), at(14, 3, 80), at(15, 4, 60, 50), ...[[0, 48], [4, 51], [8, 55], [12, 58]].map(([s, n]) => at(s, 7, 90, 0, n, 3))]);
}

const BOX = boxDef(F, P, TRANSLATE, PAGE, {
  id: 'tangerine', settings: 'nanobox-tangerine.tml',
  programNote: 'Sends this program change. The Tangerine counts the presets of its card by name, the first is 1; MIDI ProgChg must be on',
  coverage: 'Presets (preset.xml on the Tangerine\'s SD card): 8 pads with every setting of their mode, modulations, slices and multisample zones, 16 sequences, delay and reverb; and its settings file. The Tangerine sends and takes no presets over MIDI. Live over MIDI: playing pads, a mixer for each pad, start and stop, clock, choosing presets, and the controllers a preset assigns. Not included: recording and WAV files; automation in sequences is kept, not shown.',
  unitSetup: [
    { name: 'MIDI GlobIn', value: 'the channel of this connection, or Omni', need: 'playing pads from here.', more: 'Omni is the start value.' },
    { name: 'MIDI Pads', value: 'On', need: 'playing pads with notes 36 to 43.', more: 'On is the start value.' },
    { name: 'MIDI CC In', value: 'the channel of this connection, or Omni', need: 'the mixer on the Live page.', more: 'It is None at first.' },
    { name: 'MIDI ProgChg', value: 'On', need: 'choosing presets from the editor.', more: 'It is Off at first.' },
  ],
  midiNotes: ['Presets: folders in Presets on its SD card.', 'Live, on its MIDI GlobIn channel: notes 36 to 43 play the pads. A pad with a MIDI In channel plays there at the pitch of the notes.'],
  sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }, { key: 'mods', label: 'Modulations' }, { key: 'slices', label: 'Slices' }, { key: 'multi', label: 'Multisample' }, { key: 'fx', label: 'Effects' }, { key: 'song', label: 'Song' }],
  kitColumns: [['file', 'File', 'The WAV file'], ['mode', 'Mode', 'What the pad does with its sample'], ['gaindb', 'Level', ''], ['panpos', 'Pan', ''], ['pitch', 'Pitch', 'In semitones'], ['mute', 'Mute', ''], ['fx1send', 'FX1', 'Send to the delay'], ['fx2send', 'FX2', 'Send to the reverb'], ['okegrp', 'Excl', 'Pads of one group cut each other off']],
  multiColumns: [{ label: 'File', params: ['File'], role: 'patch' }, { label: 'MIDI In', params: [P.shape('sample', 'midimode').label], role: 'channel' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }],
  multiNote: 'A pad with a channel plays there at the pitch of the notes. All pads also play by notes 36 to 43 on the MIDI GlobIn channel; a pad on that same channel plays only by them.',
  demo: { waves: demoWaves, presets: () => ['Demo beat', 'Demo song', 'Demo take'].map((n, k) => demoPreset(n, k)) },
});
export const { demoCard, evenSlices } = BOX;
export default BOX.def;
export const _test = { ...BOX.test, demoWaves, F, P, X: TRANSLATE, S: { ...PAGE, SEQ_SETTINGS, SEQ_HIDDEN } };
