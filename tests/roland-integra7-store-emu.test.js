// Storing in the INTEGRA-7 against its own OS 1.21 (tests/helpers/sn-store-emu.js). Minutes: it starts the unit three times.
import def, { _test as T, MODEL } from '../js/devices/defs/roland-integra7.js';
import { M, skip, obj, fill } from './helpers/integra7-emu.js';
import { snStoreEmu } from './helpers/sn-store-emu.js';

const named = (kind) => { const o = obj(kind), d = fill(o); o.setName(d, `Kept ${kind}`); return d; };
snStoreEmu({ name: 'INTEGRA-7', id: 'roland-integra7', def, T, MODEL, skip, boot: (o) => M.boot('integra7', o), fill: named, from: 0xc40000, sectors: 16, head: 0, one: 13,
  places: [['studio', 63], ['acoustic', 255], ['drums', 0], ['pcm', 255], ['pcmkit', 31], ['synth', 1]] });
