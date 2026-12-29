// Kawai MP8 against its own operating system in an emulator: what is checked, and how, is in tests/helpers/kawai-mp.js.
import { check } from './helpers/kawai-mp.js';

check('mp8', 'setups', 'shows', 'zones');
