// Korg M50 family: what must be set on the unit first (def.unitSetup). The names of its own pages.
export const M50_SETUP = [
  { name: 'Enable Exclusive', value: 'checked', where: 'GLOBAL, MIDI: MIDI Filter', need: 'everything this editor reads and sends.', required: true },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL, Basic Setup', need: 'Store: one setting for each kind of data.' },
  { name: 'Enable Program, Bank and Combi Change', value: 'checked', where: 'GLOBAL, MIDI: MIDI Filter', need: 'selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL, Basic Setup', need: 'the right bank, until the Global page was read.' },
];
