// Kawai MP8II against its own operating system in an emulator: what is checked, and how, is in tests/helpers/kawai-mp.js.
import { check } from './helpers/kawai-mp.js';

check('mp8ii', 'setups', 'shows', 'zones');
