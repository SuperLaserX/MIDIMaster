// Korg KROME: what must be set on the unit first (def.unitSetup). The names of its own pages.
export const KROME_SETUP = [
  { name: 'Enable Exclusive', value: 'checked', where: 'GLOBAL, MIDI, MIDI Routing: MIDI Filter', need: 'everything this editor reads and sends.', required: true },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL, Basic Setup, System Preference', need: 'Store: one setting for each kind of data.' },
  { name: 'Enable Program Change, Bank Change', value: 'checked', where: 'GLOBAL, MIDI, MIDI Routing: MIDI Filter', need: 'selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL, Basic Setup, System Preference', need: 'the right bank, until the Global page was read.' },
];
