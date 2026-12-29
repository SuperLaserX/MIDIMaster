// Akai MPX8: its SD card in a card reader, or a copy of it: the shared card of akai-mpx-common.js. No message selects a kit of the unit.
import { mpxCard } from './akai-mpx-common.js';
import * as F from './akai-mpx8-files.js';
import * as P from './akai-mpx8-params.js';

export const { cardOf, setCard, openFolder, memoryCard, chooseCard, kitNumber, openKit, saveKit, putBack, numberOf, cardPage } = mpxCard({
  F, P, model: 'MPX8', pickerId: 'mpx8',
  cardNote: 'Use a card reader: the MPX8 does not show its card to a computer. Dismount the card on the computer before you take it out. The MPX8 shows only the number of a kit. Select the kit there to hear it: no message selects a kit.',
});
