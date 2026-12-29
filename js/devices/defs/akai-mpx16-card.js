// Akai MPX16: its SD card (in a reader, over the unit's own card reader mode, or a copy of it): the shared card of akai-mpx-common.js,
// and the program changes that select the kits in the unit.
import { h } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import { mpxCard } from './akai-mpx-common.js';
import * as F from './akai-mpx16-files.js';
import * as P from './akai-mpx16-params.js';

const selectKit = (g, obj) => {
  const over = () => !g.can || g.can('pc');
  return (n) => h('button.btn.small', { disabled: !g.connected || !over(), title: over() ? 'Select this kit on the MPX16 with a program change' : 'The MPX16 takes program changes only over USB', onclick: () => objectApi(g, obj).send([[0xc0, n]]) }, 'Select');
};
export const { cardOf, setCard, openFolder, memoryCard, chooseCard, kitNumber, openKit, saveKit, putBack, numberOf, cardPage } = mpxCard({
  F, P, model: 'MPX16', pickerId: 'mpx16', selectKit,
  cardNote: 'Use a card reader, or the MPX16 itself: hold MAIN while you switch it on, with USB connected. It does not play in that mode. Dismount the card on the computer before you take it out. The MPX16 shows only the number of a kit. Select the kit there to hear it: no message selects a kit of the card.',
});
