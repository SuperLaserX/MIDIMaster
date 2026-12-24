// Korg DW-8000 (1985): eight-voice keyboard. The editor is korg-dw8000-def.js.
import { dwDevice } from './korg-dw8000-def.js';

export default dwDevice({
  id: 'korg-dw8000', name: 'DW-8000', scanSeconds: 6, coverage: 'For the systems 0.7, 1.2 and 1.3.',
  writeSwitch: { name: 'WRITE switch', value: 'ENABLE', where: 'Rear panel', required: true, need: 'Store.', when: 'only to store', more: 'On DISABLE the unit refuses every store. Editing works.' },
});
