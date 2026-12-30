// The sounds in every mode, in the own program of the CA97 (kawai-ca97.js).
import { test } from 'node:test';
import { checkSounds, skip } from './helpers/kawai-ca97.js';

test('ca97: the sounds in every mode', { skip }, () => checkSounds('CA97', 'ca97'));
