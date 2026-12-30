// Korg Kaossilator Pro (2010). docs/devices/korg-kaossilator-pro.md
import { kaossilator } from './korg-kaossilator.js';
import { PRO } from './korg-kaossilator-names.js';
import { SCALES } from './korg-kaossilator-data.js';

export default kaossilator({ id: 'korg-kaossilator-pro', name: 'Kaossilator Pro', product: 0x0e, programs: PRO, scales: SCALES.pro, version: 2 });
