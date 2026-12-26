// Storing in the AE-10 with its simulator (tests/helpers/sn-store.js). A PCM drum kit takes long: it is in the emulator test.
import def, { _test as T, MODEL } from '../js/devices/defs/roland-ae10.js';
import { snStoreTests } from './helpers/sn-store.js';

snStoreTests({ id: 'roland-ae10', model: 'AE-10', def, T, MODEL, time: 5, places: [['studio', 0, 99, 99], ['acoustic', 1, 127, 127], ['pcm', 1, 255, 255]] });
