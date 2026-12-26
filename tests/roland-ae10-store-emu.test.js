// Storing in the AE-10 against its own OS 3.12 (tests/helpers/sn-store-emu.js). Minutes: it starts the unit three times.
import { existsSync } from 'node:fs';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-ae10.js';
import { snEmu } from './helpers/sn-emu.js';
import { snStoreEmu } from './helpers/sn-store-emu.js';

const tool = new URL('../tools/roland/ae/ae10.mjs', import.meta.url), AE = existsSync(tool) ? await import(tool) : null;
const E = snEmu({ id: 'ae10', def, MODEL, boot: (_id, o) => AE.boot(o) });
const named = (kind) => { const o = E.obj(kind), d = E.fill(o, o.init()); o.setName(d, `Kept ${kind}`); return d; };
snStoreEmu({ name: 'AE-10', id: 'roland-ae10', def, T, MODEL, skip: !AE?.haveImage() && 'no emulator tools or image', boot: (o) => AE.boot(o), fill: named, from: 0x700000, sectors: 4, head: 0, one: 2,
  places: [['studio', 99], ['acoustic', 127], ['kit', 15], ['pcm', 255]] });
