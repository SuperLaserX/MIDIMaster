// Korg Kaoss Pad KP3+ (2013). docs/devices/korg-kaoss-pad-kp3.md
import { kaossPad } from './korg-kaosspad.js';
import { PLUS } from './korg-kaosspad-names.js';

export default kaossPad({ id: 'korg-kaoss-pad-kp3-plus', name: 'Kaoss Pad KP3+', product: 0x1a, programs: PLUS, version: 4 });
