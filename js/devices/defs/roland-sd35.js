// Roland SD-35 MIDI player: the GS settings of its sound part, read and written (roland-sc-players.js). The address map and the lists are
// those of its manual. Its main program (1.02) runs in an emulator and passes every message on, requests too (tools/roland/players/board.mjs,
// tests/roland-players-emu.test.js). Notes: docs/devices/roland-sd35.md.
import * as SC_DATA from './roland-sc-data.js';
import { player } from './roland-sc-players.js';

// The manual's lists are the SC-50's without three effects, and with another number for one tone.
const { UNITS, TONES, NOTES } = SC_DATA, BASE = UNITS.sc50, SFX = 56;
const LEFT_OUT = ['Stream', 'Windchime', 'Laughing'];
const tones = TONES[BASE.tones].map((list, program) => list.filter(([, name]) => !LEFT_OUT.includes(name)).map(([bank, name]) => (program === 118 && bank === 9 ? [16, name] : [bank, name])));
const sfx = BASE.kits.find(([program]) => program === SFX), notes = [...NOTES, NOTES[sfx[2]].filter(([, name]) => !LEFT_OUT.includes(name))];

const NAME = 'SD-35';
export const { SC, system } = player({
  id: 'roland-sd35', name: NAME, pools: { ...SC_DATA, TONES: [tones], NOTES: notes },
  data: { tones: 0, kits: BASE.kits.map((k) => (k === sfx ? [k[0], k[1], NOTES.length, k[3]] : k)) },
  unitSetup: [
    { name: 'MIDI OUT selection', value: 'ou2 (out 2)', where: 'Hold SET, press PART ◄. Press FF for ou2, then SET. Switch the unit off and on.', need: 'reading from the unit.', required: true, more: 'With ou1 its MIDI OUT carries the song and not the sound settings.' },
    { name: 'Backup switch', value: 'on', where: 'Hold SET, press REVERB TYPE ►. Press FF for on, then SET.', need: 'keeping your settings when it is switched off.' },
    { name: 'Song', value: 'Stopped', where: 'Press STOP.', need: 'keeping what you send.', more: 'A song can start with a GS reset. Then the sounds go back to their starting values.' },
  ],
  coverage: 'Edits the 16 GS parts, both drum maps, effects and master settings of the sound source. Not covered: songs and player settings. Made from Roland\'s documents: the program of its sound source is not available. Not checked on hardware.',
});
export const { GS } = SC;

const objects = SC.def.objects.map((o) => {
  // with the backup switch on, the unit keeps what it receives
  if (o.key !== 'gsSystem') return o.sendAll ? { ...o, sendAll: { ...o.sendAll, memory: true } } : o;
  const x = { ...o, sendAll: { ...o.sendAll, memory: true, build: system }, toSyx: (d, ctx) => system(d, ctx).flat() };
  delete x.nameField; delete x.setName; return x;
});
const def = { ...SC.def, objects };
delete def.probe; // its manual has no version request
export default def;
