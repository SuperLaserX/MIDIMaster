// Access Virus A (1997, desktop): the A / B / C editor (access-virus-abc.js) with the tables of its last OS, 2.8 (the
// update Virus_A_Series_OS280, first MIDI file). Single banks A-D (its menus' SelectBank list): RAM A-B, ROM C-D (the host
// texts "Use Bank A / B to store !!!", the dump list SingleBankA / SingleBankB, ForceToBankA / B; the update's second
// MIDI file holds the 256 ROM sounds, two banks of 128 at flash 50000 / 58000). Sound format 2: page A 0 of every one of
// those ROM sounds (the B's ROM sounds carry 6, the C's 7). docs/devices/access-virus-a.md.
import { RX } from './access-virus-abc-rx.js';
import { abcModel } from './access-virus-abc.js';
import * as T from './access-virus-a-os.js';

export const BANKS_AD = [[1, 'RAM A', true], [2, 'RAM B', true], [3, 'ROM C', false], [4, 'ROM D', false]];

export default abcModel({
  model: 'Virus A', id: 'access-virus-a', rx: RX.a28, T, banks: BANKS_AD, panelByte: true, format: 2, arrangementFrom: true,
  note: 'built from its own system software (OS 2.8). Banks C-D are read only (ROM).',
});
