// What a Yamaha CS6x, CS6R or S80 needs before the editor can talk to it (def.unitSetup), from the Utility chapter of their manuals.
export const cs6xSetup = (name) => [
  { name: 'HOST SELECT', value: 'MIDI', where: 'the switch on the rear panel', need: 'everything this editor does over the MIDI connectors.', required: true },
  { name: 'DevNo', value: 'all, or this editor\'s device number', where: 'UTILITY, MIDI Ch screen', need: 'everything this editor does.', required: true, more: `off: the ${name} neither sends nor takes bulk data and parameter changes.` },
  { name: 'RcvBulk', value: 'on', where: 'UTILITY, MIDI Sw screen', need: 'sending whole sounds and storing.', required: true },
  { name: 'Mode', value: 'Voice or Performance, as the sound', where: 'the VOICE and PERFORM keys', need: 'reading, sending and storing that kind of sound.', required: true, more: 'The unit takes and sends only the sounds of the mode it is in. No MIDI message changes the mode. System settings work in both.' },
  { name: 'BankSel and PgmChng', value: 'BankSel all, PgmChng on', where: 'UTILITY, MIDI Sw screen', when: 'for Play', need: 'Play in the voice lists, and reading the presets.' },
  { name: 'Recv', value: 'the channel of this editor, or omni', where: 'UTILITY, MIDI Ch screen', when: 'for Play', need: 'Play in the voice lists, and reading the presets.' },
];
