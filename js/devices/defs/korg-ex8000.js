// Korg EX-8000 (1985): the DW-8000 as a rack, with the same programs and messages. The editor is korg-dw8000-def.js.
import { dwDevice } from './korg-dw8000-def.js';

export default dwDevice({
  id: 'korg-ex8000', name: 'EX-8000', ex: true, scanSeconds: 6, coverage: 'For the system of 1985-09-05.',
  setup: [{ name: 'Data transfer', value: '0', where: 'Parameter 78', need: 'reading and storing.', more: 'It is 0 after every power-on. On another value the unit copies programs to or from another unit itself.' }],
  notes: ['The key window (parameters 87 and 88) and data transfer (78) are set on the unit only.'],
});
