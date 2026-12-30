// What a Yamaha CP5 or CP50 needs before the editor can talk to it (def.unitSetup), from the Utility chapter of their manual.
export const cp5Setup = (name) => [
  { name: 'DevNo.', value: 'all, or this editor\'s device number', where: '[UTILITY], page 6', need: 'everything this editor does.', required: true, more: `off: the ${name} neither sends nor takes sound data.` },
  { name: 'In/Out', value: 'MIDI or USB, as the cable you use', where: '[UTILITY], page 6', need: 'everything this editor does.', required: true, more: 'Only one of the two works at a time.' },
  { name: 'TrnsRcvSw', value: 'bank&pgm', where: '[UTILITY], page 7', when: 'for Play', need: 'Play in the list, and reading external performances.' },
  { name: 'RcvCh', value: 'the channel of this editor, or omni', where: '[UTILITY], page 5', when: 'for Play', need: 'Play in the list, and reading external performances.' },
];
