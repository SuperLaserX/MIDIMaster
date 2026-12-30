// The sounds in every mode, in the own program of the CA67 (kawai-ca97.js).
import { test } from 'node:test';
import { checkSounds, skip } from './helpers/kawai-ca97.js';

test('ca67: the sounds in every mode', { skip }, () => checkSounds('CA67', 'ca67'));
