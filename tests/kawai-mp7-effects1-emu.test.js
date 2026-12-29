// Kawai MP7 against its own program in an emulator: what is checked, and how, is in tests/helpers/kawai-mp7.js.
import { check } from './helpers/kawai-mp7.js';

await check('mp7', 'effects1', 'effects2');
