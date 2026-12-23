// What the models of the Alesis QS line have in common in words: the setup boxes, coverage texts and card labels
// (alesis-qs6.js ... alesis-qsr.js). docs/devices/alesis-qs.md.

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
/** The sound groups of a card, as each model's display writes them. */
export const CARDS_CART = { groups: seq(8, (i) => `CART ${i}`), drums: seq(6, (i) => `CRT D${i}`) }; // QS6, QS7, QS8, QSR
export const CARDS_61 = { groups: seq(8, (i) => `CardA${i}`), drums: [...seq(3, (i) => `CrdAD${i}`), ...seq(3, (i) => `CrdBD${i}`)] };
export const CARDS_62 = { groups: seq(8, (i) => `Card ${i}`), drums: [...seq(3, (i) => `CardD${i}`), ...seq(3, (i) => `CrdBD${i}`)] };

/** The display's words for the keyboard mode: the 16-letter line of the QS6, QS7 and QS8, and the shorter one. */
export const WORDS_LONG = { normal: 'NORMAL', solo: 'CH SOLO', out: 'OUT ' };
export const WORDS_SHORT = { normal: 'Norm', solo: 'Solo', out: 'Out' };

const ANSWERS = 'everything: with another setting the unit does not answer.';
/** The settings no message can make safely: a unit on the serial port or on THRU does not answer on MIDI. */
export const setupItems = ({ io = true, thru = 'MIDI Out', where, long = false }) => [
  ...(io ? [{ name: 'I/O', value: 'MIDI', where: where?.io, need: ANSWERS, required: true, when: 'on the MIDI sockets', more: 'The other choices give the connection to the computer (serial) port.' }] : []),
  { name: thru, value: 'OUT', where: where?.out, need: ANSWERS, required: true },
  { name: long ? 'MIDI PRG SEL' : 'MIDI PrgSl', value: 'ON', need: 'choosing presets.' },
].map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)));

export const coverage = (name, { keyboard, count }) => `Edits the ${name}'s programs (four sounds from its ${count} by name, each a keyboard sound or ten drums, with filter, three LFOs, three envelopes and six modulations; the five effect configurations), its mixes of 16 channels and its global settings${keyboard ? ', keyboard included' : ''}. All presets by name; User programs and mixes read, stored and backed up. Sounds on cards show as numbers.`;
