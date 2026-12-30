// What a Yamaha CP88 / CP73 or CK88 / CK61 needs before the editor can talk to it (def.unitSetup), from the menu lists of their manuals.
export const stageSetup = (name, where) => [
  { name: 'MIDI Port', value: 'On for the connection you use', where: `${where.midi}, MIDI Port`, need: 'everything this editor does.', required: true, more: 'USB and MIDI can both be On. USB port 1 is the unit itself; port 2 is its MIDI sockets.' },
  { name: 'Device Number', value: 'All, or this editor\'s device number', where: where.device, need: 'everything this editor does.', required: true, more: `Off: the ${name} neither sends nor takes sound data. As delivered: All.` },
  { name: 'Tx/Rx Pgm Change', value: 'On', where: where.program, when: 'for Play', need: 'Play in the list.', more: 'Tx/Rx Bank Select must be On too. Both are On as delivered.' },
  { name: 'MIDI Control', value: 'On', where: `${where.midi}, MIDI Control`, when: 'to follow the panel', need: 'the page to follow the knobs of the unit.', more: 'Off as delivered. Edits from the computer work without it. You can also set it on the System page.' },
];
