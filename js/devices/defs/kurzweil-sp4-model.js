// The objects and messages of the Kurzweil SP4-7, SP76II, SP5-8, Artis and Artis SE: kurzweil-vast-model.js as their OSes have it, alike but for the
// product number. Beside the PC3: programs with a table of entry values, setups of four zones, one more part of the global settings.
import { vastModel } from './kurzweil-vast-model.js';

const INFO = 0xe5 + 32 * 0x13e + 64, INFO_MAX = 2048;
/** first: the ID that Program Change 0 selects. */
export const sp4Model = (product, first = 0) => vastModel({
  first,
  model: [product],
  P: { COMMON: 0xe5, KB3: 0x89, KB3_SIZE: 92, LAYER: 0x13e, LAYERS: 32, COUNT: 0x28, FLAGS: 0x29, ARP: INFO - 64, ARP_SIZE: 64, INFO, INFO_MAX, VPS: INFO + 2 + INFO_MAX, VPS_MAX: 80, USER_IDS: 1025 },
  S: { COMMON: 0x15d, SEG0: 3, SEG1: 0x1e, ZONE: 0x4c0, ZONES: 4, COUNT: 0x1d, SWITCHES: 0x41a },
  G: { SIZES: [77, 319, 870, 130, 326], AT: [0, 77, 396, 1266, 1396], SIZE: 1722 },
});
export const SP4 = sp4Model(0x0b), SP5 = sp4Model(0x10), ARTIS = sp4Model(0x13, 1), ARTIS_SE = sp4Model(0x17, 1);
