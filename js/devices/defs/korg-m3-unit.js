// Korg M3: what must be set on the unit first (def.unitSetup). The names of its own pages.
export const M3_SETUP = [
  { name: 'Enable Exclusive', value: 'checked', where: 'GLOBAL, P1: MIDI: MIDI Filter', need: 'everything this editor reads and sends.', required: true },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL, P0: Basic Setup, System Preference', need: 'Store: one setting for each kind of data.' },
  { name: 'Enable Program, Bank and Combi Change', value: 'checked', where: 'GLOBAL, P1: MIDI: MIDI Filter', need: 'selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL, P0: Basic Setup, System Preference', need: 'the right bank, until the Global page was read.' },
];
