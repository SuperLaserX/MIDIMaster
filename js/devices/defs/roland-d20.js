import { d10Family } from './roland-d10.js';

export default d10Family({
  id: 'roland-d20', model: 'D-20', deviceIds: ['roland-d10', 'roland-d110'],
  unitSetup: [
    { name: 'Exclu Unit#', value: '17', where: 'MIDI, then PAGE until Exclu Unit# shows', need: 'everything this editor reads and sends.', required: true, more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
  ],
  systemNote: 'x', coverage: 'x',
});
