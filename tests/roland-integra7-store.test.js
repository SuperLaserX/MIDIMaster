// Storing in the INTEGRA-7 with its simulator (tests/helpers/sn-store.js). A PCM drum kit takes long: it is in the emulator test.
import def, { _test as T, MODEL } from '../js/devices/defs/roland-integra7.js';
import { snStoreTests } from './helpers/sn-store.js';

const user = (kind, n) => { const bank = T.BANKS[kind].findIndex((b) => b.user !== undefined && n >= b.user && n < b.user + b.count); return [kind, bank, n - T.BANKS[kind][bank].user, n]; };
snStoreTests({ id: 'roland-integra7', model: 'INTEGRA-7', def, T, MODEL, time: 19, places: [user('studio', 63), user('acoustic', 255), user('synth', 511), user('drums', 0), user('pcm', 129)] });
